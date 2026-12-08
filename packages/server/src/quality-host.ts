import {z} from 'zod';
import {canonical} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {Id} from '@camery/script/contracts';
import {QualityError} from '@camery/script/quality';
import {QualityKeySchema,QualityBatchReferenceSchema,captureQualityProgress,enqueueQualityBatch,qualityBatchReference,QUALITY_WORKFLOW,QUALITY_WORKFLOW_VERSION} from '@camery/script/quality/node';
import type {PostgresQualityStore,QualityHost,QualityKey,QualityBatchAddress} from '@camery/script/quality/node';
import type {DurableStore,DurableWorker} from '@camery/durable';
import {EditorialCatalogSliceSchema,type EditorialRunCatalogReader} from './editorial/run-catalog.js';
import type {QualityStageCoverageReader} from './quality-catalog.js';

const Scope=QualityKeySchema.omit({runId:true});
const Settings=z.strictObject({authorId:Id,workerId:Id,pollMs:z.int().min(50).max(60000),runsPerRound:z.int().min(1).max(50),batchesPerRound:z.int().min(1).max(50)});
const phases=['story','continuity','production'] as const;
type Store=Pick<PostgresQualityStore,'read'|'readBatch'|'isRunnable'|'isCurrent'|'completeStage'>;
export interface QualityHostOptions {readonly scope:{readonly tenantId:string;readonly projectId:string};readonly authorId:string;readonly workerId:string;readonly store:Store;readonly catalog:EditorialRunCatalogReader;readonly coverage:QualityStageCoverageReader;readonly durable:Pick<DurableStore,'get'|'enqueue'>;readonly worker:Pick<DurableWorker,'hasWorkflow'|'runTask'>;readonly pollMs?:number;readonly runsPerRound?:number;readonly batchesPerRound?:number}
function field(input:unknown,name:string,optional=false):unknown {const descriptor=Object.getOwnPropertyDescriptor(input,name);if(optional&&descriptor===undefined)return undefined;if(!descriptor||!('value'in descriptor))throw new Error();return descriptor.value;}
function method<T>(input:unknown,name:string):T {let owner:unknown=input;for(let depth=0;owner!==null&&depth<8;depth++){const descriptor=Object.getOwnPropertyDescriptor(owner,name);if(descriptor){if(!('value'in descriptor)||typeof descriptor.value!=='function')throw new Error();return descriptor.value.bind(input) as T;}owner=Object.getPrototypeOf(owner);}throw new Error();}
function pause(signal:AbortSignal,milliseconds:number):Promise<void>{if(signal.aborted)return Promise.resolve();return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,milliseconds);signal.addEventListener('abort',done,{once:true});});}

/** Explicit delegation to the original author; no review, revise, restart, relay or new-run authority. */
export function createQualityWorkerHost(scopeInput:unknown,authorInput:unknown):(key:Readonly<QualityKey>)=>QualityHost {
  const scope=Object.freeze(Scope.parse(snapshotJson(scopeInput,2048))),authorId=Id.parse(snapshotJson(authorInput,1024));
  return input=>{const key=QualityKeySchema.parse(snapshotJson(input,2048));if(key.tenantId!==scope.tenantId||key.projectId!==scope.projectId)throw new QualityError('FORBIDDEN','quality worker scope','host');return {actor:{kind:'human',id:authorId},scope,at:new Date().toISOString(),authorize:request=>['quality:read','quality:run','outline:read','screenplay:read'].includes(request.action)&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};};
}
interface Pending {key:QualityKey;runDigest:string;addresses:Array<{address:QualityBatchAddress;reference:z.infer<typeof QualityBatchReferenceSchema>}>;stage:{cycle:1|2;phase:typeof phases[number];expected:number}|null}

/** Every catalog pass visits every run at one batch index per eligible role, including old paid tails. */
export function createQualityHost(options:QualityHostOptions){
  const captured=(()=>{try{
    const scope=Object.freeze(Scope.parse(snapshotJson(field(options,'scope'),2048))),settings=Object.freeze(Settings.parse(snapshotJson({authorId:field(options,'authorId'),workerId:field(options,'workerId'),pollMs:field(options,'pollMs',true)??1000,runsPerRound:field(options,'runsPerRound',true)??20,batchesPerRound:field(options,'batchesPerRound',true)??20},4096)));
    const original=field(options,'store'),tasks=field(options,'durable'),worker=field(options,'worker');
    const store={read:method<Store['read']>(original,'read'),readBatch:method<Store['readBatch']>(original,'readBatch'),isRunnable:method<Store['isRunnable']>(original,'isRunnable'),isCurrent:method<Store['isCurrent']>(original,'isCurrent'),completeStage:method<Store['completeStage']>(original,'completeStage')};
    if(method<DurableWorker['hasWorkflow']>(worker,'hasWorkflow')(QUALITY_WORKFLOW,QUALITY_WORKFLOW_VERSION)!==true)throw new Error();
    return {scope,settings,store,readPage:method<EditorialRunCatalogReader['list']>(field(options,'catalog'),'list'),readCoverage:method<QualityStageCoverageReader['read']>(field(options,'coverage'),'read'),durable:{get:method<DurableStore['get']>(tasks,'get'),enqueue:method<DurableStore['enqueue']>(tasks,'enqueue')},runTask:method<DurableWorker['runTask']>(worker,'runTask'),hostFor:createQualityWorkerHost(scope,settings.authorId)};
  }catch{throw new QualityError('INVALID_INPUT','quality worker configuration','host');}})();
  const {scope,settings,store,readPage,readCoverage,durable,runTask,hostFor}=captured;
  let afterRunId:string|undefined,remaining:Array<{runId:string;runDigest:string}>=[],pageEndsScan=false,scanPass=0,pending:Pending|null=null,busy=false;
  async function round(signal?:AbortSignal){
    if(busy)throw new QualityError('CONFLICT','quality concurrent round','host');busy=true;let visited=0,dispatched=0,executed=0,stages=0,waiting=0,errors=0;
    const tasks={get:durable.get,enqueue:async(input:Parameters<DurableStore['enqueue']>[0])=>{if(signal?.aborted)throw new QualityError('CONFLICT','quality host stopped','host');return durable.enqueue(input);}};
    try{
      while(!signal?.aborted&&dispatched<settings.batchesPerRound){
        if(!pending){
          if(visited>=settings.runsPerRound)break;
          if(!remaining.length){
            if(pageEndsScan){pageEndsScan=false;afterRunId=undefined;scanPass=(scanPass+1)%8192;break;}
            const page=EditorialCatalogSliceSchema.parse(snapshotJson(await readPage({...scope,kind:'quality',...(afterRunId?{afterRunId}:{})}),32768));
            if(page.items.some((row,index)=>row.runId<=(index===0?afterRunId??'':page.items[index-1]!.runId))||page.nextAfterRunId!==null&&(page.items.length!==20||page.nextAfterRunId!==page.items.at(-1)!.runId))throw new QualityError('STORAGE_FAILED','quality host catalog','storage');
            remaining=page.items;afterRunId=page.nextAfterRunId??undefined;pageEndsScan=page.nextAfterRunId===null;
            if(!remaining.length){pageEndsScan=false;afterRunId=undefined;scanPass=(scanPass+1)%8192;break;}
          }
          const summary=remaining.shift()!;visited++;
          try{
            const key={...scope,runId:summary.runId},progress=captureQualityProgress(key,await store.read(key,hostFor(key)));if(signal?.aborted)break;
            if(progress.run.digest!==summary.runDigest)throw new QualityError('STORAGE_FAILED','quality catalog run binding','run');if(progress.run.authorId!==settings.authorId)continue;
            const addresses:Pending['addresses']=[];
            for(const material of progress.cycles){const active=progress.state.projection.cycles[material.record.number-1]!;if(!material.plan)continue;
              for(const [index,phase] of phases.entries()){if(index>active.stages.length)continue;const address={cycle:material.record.number,phase,index:scanPass%material.plan.phases[phase].batches.length};addresses.push({address,reference:qualityBatchReference(progress.run,material.record,address)});}
            }
            const latest=progress.cycles.at(-1)!,proof=progress.state.projection.cycles.at(-1)!,phase=phases[proof.stages.length];
            const stage=phase&&latest.plan&&progress.state.projection.status==='awaiting_'+phase?{cycle:latest.record.number,phase,expected:latest.plan.phases[phase].batches.length}:null;
            pending={key,runDigest:summary.runDigest,addresses,stage};
          }catch{if(signal?.aborted)break;errors++;continue;}
        }
        if(signal?.aborted)break;
        const selected=pending.addresses.shift();
        if(selected){dispatched++;
          try{const dispatch=await enqueueQualityBatch(store,tasks,pending.key,selected.address,hostFor(pending.key));if(signal?.aborted)break;
            if(dispatch.state==='task'){
              if(canonical(QualityBatchReferenceSchema.parse(snapshotJson(dispatch.task.input,8192)))!==canonical(selected.reference))throw new QualityError('STORAGE_FAILED','quality dispatched reference','task');
              // Reconciling/failed/cancelled tasks keep their exact original identity for explicit reconciliation.
              if(['queued','running','waiting'].includes(dispatch.task.status)){const result=await runTask({tenantId:scope.tenantId,taskId:dispatch.task.taskId},settings.workerId);if(result)executed++;}
            }else if(dispatch.state!=='stale_or_out_of_order'&&dispatch.runDigest!==pending.runDigest)throw new QualityError('STORAGE_FAILED','quality saved run binding','run');
          }catch{if(signal?.aborted)break;errors++;}
        }
        if(pending.addresses.length===0&&!signal?.aborted){
          const selectedRun=pending;pending=null;
          if(selectedRun.stage)try{
            const stage=selectedRun.stage,coverage=await readCoverage({...selectedRun.key,cycle:stage.cycle,phase:stage.phase});if(signal?.aborted)break;
            if(coverage.recorded===stage.expected&&coverage.firstIndex===0&&coverage.lastIndex===stage.expected-1){await store.completeStage(selectedRun.key,stage.cycle,stage.phase,hostFor(selectedRun.key));stages++;}else waiting++;
          }catch(error){if(signal?.aborted)break;if(error instanceof QualityError&&['CONFLICT','INCOMPLETE'].includes(error.code))waiting++;else errors++;}
        }
      }
      return Object.freeze({visited,dispatched,executed,stages,waiting,errors});
    }finally{busy=false;}
  }
  return Object.freeze({round,async run(signal:AbortSignal){let rounds=0,errors=0;while(!signal.aborted){const result=await round(signal);rounds++;errors+=result.errors;await pause(signal,settings.pollMs);}return {reason:'stopped' as const,rounds,errors};}});
}
