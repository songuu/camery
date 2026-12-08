import {z} from 'zod';
import {freeze} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {Name} from '@camery/agents';
import {DurableError,type DurableStore,type DurableWorker,type Task} from '@camery/durable';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewTaskSchema,TrendReviewRunReceiptSchema} from '@camery/ir/trend-review-task';
import {TrendReviewLaunchSchema,trendReviewAnalysesEqual} from '@camery/ir/trend-review-start';
import {captureTrendReviewPreparation} from './review-start-data.js';
import {TrendsError} from './contracts.js';
import {trendDigest} from './data.js';
import {enqueueTrendReviewTask,TrendReviewWorkflowPlanSchema} from './review-workflow.js';
import {exportTrendReviewRun} from './review-delivery.js';
import type {TrendReviewArchive} from './review-archive.js';

export const TREND_REVIEW_HOST_BYTES=2097152;
export const TrendReviewHostEntrySchema=z.strictObject({taskId:Name,command:TrendReviewTaskSchema,availableAt:z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value),maxAttempts:z.int().min(1).max(100).default(8),plan:TrendReviewWorkflowPlanSchema,launch:TrendReviewLaunchSchema.optional()}).refine(value=>{
  if(!value.launch)return true;
  try{
    const command=value.launch.command,preparation=captureTrendReviewPreparation(value.launch.preparation),plan=value.plan,preset=preparation.preset;
    const resources=[...new Set([command.analysis.query.selector.objectId,...(command.analysis.candidateId?[command.analysis.candidateId]:[])])];
    return value.maxAttempts===8&&plan.logicalTaskId===undefined&&command.taskId===value.taskId&&command.availableAt===value.availableAt&&command.role===value.command.role&&trendReviewAnalysesEqual(command.analysis,value.command.analysis)
      &&value.command.projectId===preparation.projectKey&&plan.projectId===preparation.projectKey&&plan.subjectId===preparation.subjectId&&plan.nativeProjectId===preparation.source.projectId
      &&trendDigest(plan.taskBudget)===trendDigest(preset.taskBudget)&&trendDigest(plan.allocationBudget)===trendDigest(preset.allocationBudget)
      &&plan.objectIds.length===resources.length&&resources.every(id=>plan.objectIds.includes(id));
  }catch{return false;}
});
const Entry=TrendReviewHostEntrySchema;
export const TrendReviewHostManifestSchema=z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,subjectId:IntakeIdSchema,entries:z.array(Entry).min(1).max(100)}).refine(value=>
  new Set(value.entries.map(row=>row.taskId)).size===value.entries.length&&value.entries.every(row=>{
    const plan=row.plan,analysis=row.command.analysis,resources=[analysis.query.selector.objectId,...(analysis.candidateId?[analysis.candidateId]:[])];
    return row.command.projectId===value.projectId&&plan.projectId===value.projectId&&plan.subjectId===value.subjectId
      &&(!row.launch||row.launch.preparation.tenantId===value.tenantId&&plan.allocationId===`trend-allocation_${trendDigest({tenantId:value.tenantId,projectId:value.projectId,subjectId:value.subjectId,taskId:row.taskId})}`)
      &&plan.taskBudget.maxSteps<=8&&plan.allocationBudget.maxSteps<=8&&plan.taskBudget.currency===plan.allocationBudget.currency
      &&resources.every(id=>plan.objectIds.includes(id));
  }));
export type TrendReviewHostManifest=z.infer<typeof TrendReviewHostManifestSchema>;
export function captureTrendReviewHostManifest(input:unknown):Readonly<TrendReviewHostManifest>{
  try{return freeze(TrendReviewHostManifestSchema.parse(snapshotJson(input,TREND_REVIEW_HOST_BYTES,16384)));}
  catch{throw new TrendsError('INVALID_INPUT','trend review host manifest');}
}
export interface TrendReviewHostObservation{
  readonly taskId:string;readonly role:'development'|'screening';readonly state:'waiting'|'blocked'|'completed'|'error';
  readonly taskStatus?:Task['status'];readonly reviewState?:'advisory'|'blocked';readonly reason?:string|null;readonly code?:string;
}
export interface TrendReviewHostOptions{
  readonly manifest:TrendReviewHostManifest;readonly workerId:string;readonly pollMs?:number;readonly tasksPerRound?:number;
  readonly durable:Pick<DurableStore,'get'|'enqueue'|'steps'>;readonly worker:Pick<DurableWorker,'hasWorkflow'|'runTask'>;
  readonly archive:Pick<TrendReviewArchive,'read'>;readonly onObservation?:(value:TrendReviewHostObservation)=>unknown;
}
const Settings=z.strictObject({workerId:Name,pollMs:z.int().min(50).max(60000),tasksPerRound:z.int().min(1).max(100)});
function pause(signal:AbortSignal,milliseconds:number):Promise<void>{
  if(signal.aborted)return Promise.resolve();
  return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,milliseconds);signal.addEventListener('abort',done,{once:true});});
}

/** Explicit trusted task list, exact dispatch and actual terminal receipts; no queue-wide claim or new task identity. */
export function createTrendReviewHost(options:TrendReviewHostOptions){
  const manifest=captureTrendReviewHostManifest(options.manifest),settings=freeze(Settings.parse(snapshotJson({workerId:options.workerId,pollMs:options.pollMs??1000,tasksPerRound:options.tasksPerRound??20},4096)));
  const get=options.durable.get.bind(options.durable),enqueue=options.durable.enqueue.bind(options.durable),steps=options.durable.steps.bind(options.durable),runTask=options.worker.runTask.bind(options.worker),readArchive=options.archive.read.bind(options.archive),notify=options.onObservation;
  for(const role of new Set(manifest.entries.map(row=>row.command.role)))if(!options.worker.hasWorkflow(`camery.trends.review.${role}`,1))throw new TrendsError('INVALID_INPUT','trend review host workflow registration');
  const checked=new Set<string>(),lastObservations=new Map<string,string>();let cursor=0,busy=false;
  function captureTask(task:Task,entry:TrendReviewHostManifest['entries'][number]){
    const input=TrendReviewTaskSchema.safeParse(snapshotJson(task.input,262144,16384));
    if(task.tenantId!==manifest.tenantId||task.taskId!==entry.taskId||task.workflow!==`camery.trends.review.${entry.command.role}`||task.version!==1||task.maxAttempts!==entry.maxAttempts
      ||!input.success||trendDigest(input.data)!==trendDigest(entry.command))throw new TrendsError('STORAGE_FAILED','trend review host original task binding');
    return task;
  }
  async function round(signal?:AbortSignal){
    if(busy)throw new TrendsError('INVALID_INPUT','concurrent trend review host round');busy=true;
    let visited=0,registered=0,executed=0,completed=0,blocked=0,waiting=0,errors=0,notificationErrors=0;
    const publish=async(value:TrendReviewHostObservation)=>{
      if(!notify)return;const key=JSON.stringify(value);if(lastObservations.get(value.taskId)===key)return;
      try{await notify(freeze(value));lastObservations.set(value.taskId,key);}catch{notificationErrors++;}
    };
    try{
      while(!signal?.aborted&&visited<Math.min(settings.tasksPerRound,manifest.entries.length)){
        const entry=manifest.entries[cursor]!;cursor=(cursor+1)%manifest.entries.length;visited++;
        try{
          let task:Task;
          if(!checked.has(entry.taskId)){
            // First visit also checks the immutable original availableAt via the existing enqueue conflict rule.
            if(signal?.aborted)break;
            task=captureTask(await enqueueTrendReviewTask({enqueue},{tenantId:manifest.tenantId,taskId:entry.taskId,command:entry.command,availableAt:entry.availableAt,maxAttempts:entry.maxAttempts}),entry);
            checked.add(entry.taskId);registered++;
          }else{
            const stored=await get({tenantId:manifest.tenantId,taskId:entry.taskId});if(!stored)throw new TrendsError('STORAGE_FAILED','trend review host original task disappeared');task=captureTask(stored,entry);
          }
          if(signal?.aborted)break;
          if(['queued','running','waiting'].includes(task.status)){
            const result=await runTask({tenantId:manifest.tenantId,taskId:entry.taskId},settings.workerId);
            if(result){executed++;task=captureTask(result,entry);}
            // A process stop does not interrupt the original model/journal tail or cancel the task.
            if(signal?.aborted)break;
          }
          if(task.status==='succeeded'){
            const parsed=TrendReviewRunReceiptSchema.safeParse(snapshotJson(task.output,262144,16384));
            if(!parsed.success)throw new TrendsError('STORAGE_FAILED','trend review host terminal receipt');const receipt=parsed.data,analysis=entry.command.analysis;
            if(receipt.tenantId!==manifest.tenantId||receipt.projectId!==manifest.projectId||receipt.subjectId!==manifest.subjectId||receipt.taskId!==entry.taskId||receipt.role!==entry.command.role
              ||receipt.report.objectId!==analysis.query.selector.objectId||receipt.report.objectVersion!==analysis.query.selector.objectVersion||receipt.report.candidateId!==(analysis.candidateId??null)
              ||receipt.report.sourceKind!==(analysis.mode==='native'?'native_head':'candidate_preview'))throw new TrendsError('STORAGE_FAILED','trend review host terminal source binding');
            completed++;await publish({taskId:entry.taskId,role:entry.command.role,state:'completed',taskStatus:task.status,reviewState:receipt.state,reason:receipt.reason});
          }else if(['failed','cancelled','reconciling'].includes(task.status)){
            blocked++;await publish({taskId:entry.taskId,role:entry.command.role,state:'blocked',taskStatus:task.status});
          }else if(['queued','running','waiting'].includes(task.status)){
            waiting++;await publish({taskId:entry.taskId,role:entry.command.role,state:'waiting',taskStatus:task.status});
          }else throw new TrendsError('STORAGE_FAILED','trend review host original task status');
        }catch(error){if(signal?.aborted)break;errors++;await publish({taskId:entry.taskId,role:entry.command.role,state:'error',code:error instanceof TrendsError?error.code:error instanceof DurableError&&error.code==='TASK_CONFLICT'?'CONFIG_CONFLICT':'STORAGE_FAILED'});}
      }
      return freeze({visited,registered,executed,completed,blocked,waiting,errors,notificationErrors});
    }finally{busy=false;}
  }
  return Object.freeze({round,async readDelivery(taskId:string){
    const captured=Name.safeParse(snapshotJson(taskId,1024)),entry=captured.success?manifest.entries.find(row=>row.taskId===captured.data):undefined;
    if(!entry)throw new TrendsError('NOT_FOUND','configured trend review task');
    const original=await get({tenantId:manifest.tenantId,taskId:entry.taskId});if(!original)throw new TrendsError('NOT_FOUND','original trend review task');captureTask(original,entry);
    return exportTrendReviewRun({journal:{get,steps},archive:{read:readArchive}},{tenantId:manifest.tenantId,projectId:manifest.projectId,subjectId:manifest.subjectId,taskId:entry.taskId});
  },async run(signal:AbortSignal){
    let rounds=0,errors=0,notificationErrors=0;
    while(!signal.aborted){const result=await round(signal);rounds++;errors+=result.errors;notificationErrors+=result.notificationErrors;await pause(signal,settings.pollMs);}
    return freeze({reason:'stopped' as const,rounds,errors,notificationErrors});
  }});
}
