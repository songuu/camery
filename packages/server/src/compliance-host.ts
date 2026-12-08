import {z} from 'zod';
import {canonical} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {ComplianceError,Id} from '@camery/compliance';
import {ScanKeySchema,BatchTaskReferenceSchema,captureScanProgress,enqueuePrecheckBatch,batchReference,MAX_BATCHES,CLASSIFICATION_WORKFLOW,CLASSIFICATION_WORKFLOW_VERSION} from '@camery/compliance/node';
import type {PostgresPrecheckStore,ComplianceHost,ScanKey} from '@camery/compliance/node';
import type {DurableStore,DurableWorker} from '@camery/durable';
import {EditorialCatalogSliceSchema,type EditorialRunCatalogReader} from './editorial/run-catalog.js';

const Scope=ScanKeySchema.omit({runId:true}),Settings=z.strictObject({authorId:Id,workerId:Id,pollMs:z.int().min(50).max(60000),runsPerRound:z.int().min(1).max(50)});
type Store=Pick<PostgresPrecheckStore,'read'|'readBatch'|'isCurrent'|'complete'>;
export interface ComplianceHostOptions {readonly scope:{readonly tenantId:string;readonly projectId:string};readonly authorId:string;readonly workerId:string;readonly store:Store;readonly catalog:EditorialRunCatalogReader;readonly durable:Pick<DurableStore,'get'|'enqueue'>;readonly worker:Pick<DurableWorker,'hasWorkflow'|'runTask'>;readonly pollMs?:number;readonly runsPerRound?:number}
function field(input:unknown,name:string,optional=false):unknown {const descriptor=Object.getOwnPropertyDescriptor(input,name);if(optional&&descriptor===undefined)return undefined;if(!descriptor||!('value'in descriptor))throw new Error();return descriptor.value;}
function method<T>(input:unknown,name:string):T {let owner:unknown=input;for(let depth=0;owner!==null&&depth<8;depth++){const descriptor=Object.getOwnPropertyDescriptor(owner,name);if(descriptor){if(!('value'in descriptor)||typeof descriptor.value!=='function')throw new Error();return descriptor.value.bind(input) as T;}owner=Object.getPrototypeOf(owner);}throw new Error();}
function pause(signal:AbortSignal,milliseconds:number):Promise<void>{if(signal.aborted)return Promise.resolve();return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,milliseconds);signal.addEventListener('abort',done,{once:true});});}

/** Delegate only one explicitly configured original author and project, never a catalog-supplied identity. */
export function createComplianceWorkerHost(scopeInput:unknown,authorInput:unknown):(key:Readonly<ScanKey>)=>ComplianceHost {
  const scope=Object.freeze(Scope.parse(snapshotJson(scopeInput,2048))),authorId=Id.parse(snapshotJson(authorInput,1024));
  return input=>{const key=ScanKeySchema.parse(snapshotJson(input,2048));if(key.tenantId!==scope.tenantId||key.projectId!==scope.projectId)throw new ComplianceError('FORBIDDEN','precheck worker scope','host');return {actor:{kind:'human',id:authorId},scope,at:new Date().toISOString(),authorize:request=>['compliance:read','compliance:scan'].includes(request.action)&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};};
}
export function createComplianceWorkerSourceHost(host:ComplianceHost){return {actor:host.actor,scope:host.scope,at:host.at,authorize:(request:{action:string;scope:{tenantId:string;projectId:string}})=>['outline:read','screenplay:read'].includes(request.action)&&host.authorize({action:'compliance:read',scope:request.scope})};}

/** One batch per run per complete catalog pass gives large scans a bounded turn without starving later runs. */
export function createComplianceHost(options:ComplianceHostOptions){
  const captured=(()=>{try{
    const scope=Object.freeze(Scope.parse(snapshotJson(field(options,'scope'),2048))),settings=Object.freeze(Settings.parse(snapshotJson({authorId:field(options,'authorId'),workerId:field(options,'workerId'),pollMs:field(options,'pollMs',true)??1000,runsPerRound:field(options,'runsPerRound',true)??20},4096)));
    const original=field(options,'store'),tasks=field(options,'durable'),worker=field(options,'worker');
    if(method<DurableWorker['hasWorkflow']>(worker,'hasWorkflow')(CLASSIFICATION_WORKFLOW,CLASSIFICATION_WORKFLOW_VERSION)!==true)throw new Error();
    return {scope,settings,store:{read:method<Store['read']>(original,'read'),readBatch:method<Store['readBatch']>(original,'readBatch'),isCurrent:method<Store['isCurrent']>(original,'isCurrent'),complete:method<Store['complete']>(original,'complete')},durable:{get:method<DurableStore['get']>(tasks,'get'),enqueue:method<DurableStore['enqueue']>(tasks,'enqueue')},readPage:method<EditorialRunCatalogReader['list']>(field(options,'catalog'),'list'),runTask:method<DurableWorker['runTask']>(worker,'runTask'),hostFor:createComplianceWorkerHost(scope,settings.authorId)};
  }catch{throw new ComplianceError('INVALID_INPUT','precheck worker configuration','host');}})();
  const {scope,settings,store,durable,readPage,runTask,hostFor}=captured;
  let afterRunId:string|undefined,remaining:Array<{runId:string;runDigest:string}>=[],pageEndsScan=false,scanPass=0,busy=false;
  async function round(signal?:AbortSignal){
    if(busy)throw new ComplianceError('CONFLICT','precheck concurrent round','host');busy=true;let visited=0,executed=0,completed=0,waiting=0,errors=0;
    const tasks={get:durable.get,enqueue:async(input:Parameters<DurableStore['enqueue']>[0])=>{if(signal?.aborted)throw new ComplianceError('CONFLICT','precheck host stopped','host');return durable.enqueue(input);}};
    try{
      while(visited<settings.runsPerRound&&!signal?.aborted){
        if(!remaining.length){
          if(pageEndsScan){pageEndsScan=false;afterRunId=undefined;scanPass=(scanPass+1)%MAX_BATCHES;break;}
          const page=EditorialCatalogSliceSchema.parse(snapshotJson(await readPage({...scope,kind:'compliance',...(afterRunId?{afterRunId}:{})}),32768));
          if(page.items.some((row,index)=>row.runId<=(index===0?afterRunId??'':page.items[index-1]!.runId))||page.nextAfterRunId!==null&&(page.items.length!==20||page.nextAfterRunId!==page.items.at(-1)!.runId))throw new ComplianceError('STORAGE_FAILED','precheck host catalog','storage');
          remaining=page.items;afterRunId=page.nextAfterRunId??undefined;pageEndsScan=page.nextAfterRunId===null;
          if(!remaining.length){pageEndsScan=false;afterRunId=undefined;scanPass=(scanPass+1)%MAX_BATCHES;break;}
        }
        const summary=remaining.shift()!;visited++;
        try{
          const key={...scope,runId:summary.runId};let progress=captureScanProgress(key,await store.read(key,hostFor(key)));if(signal?.aborted)break;
          if(progress.run.digest!==summary.runDigest)throw new ComplianceError('STORAGE_FAILED','precheck catalog run binding','run');if(progress.run.authorId!==settings.authorId)continue;
          // Even a completed or stale scan can still own an original paid task/settlement tail.
          const index=scanPass%progress.run.manifest.length,reference=batchReference(progress.run,index),dispatch=await enqueuePrecheckBatch(store,tasks,key,index,hostFor(key));if(signal?.aborted)break;
          if(dispatch.state==='task'){
            if(canonical(BatchTaskReferenceSchema.parse(snapshotJson(dispatch.task.input,8192)))!==canonical(reference))throw new ComplianceError('STORAGE_FAILED','precheck dispatched reference','task');
            if(['queued','running','waiting'].includes(dispatch.task.status)){
              const result=await runTask({tenantId:scope.tenantId,taskId:dispatch.task.taskId},settings.workerId);if(signal?.aborted)break;
              if(result){executed++;progress=captureScanProgress(key,await store.read(key,hostFor(key)));if(progress.run.digest!==summary.runDigest||progress.run.authorId!==settings.authorId)throw new ComplianceError('STORAGE_FAILED','precheck executed run binding','run');}
            }
          }else if(dispatch.state==='advisory_available'&&(dispatch.runDigest!==summary.runDigest||dispatch.index!==index))throw new ComplianceError('STORAGE_FAILED','precheck saved result binding','run');
          if(signal?.aborted)break;
          if(progress.completion===null){
            if(progress.batches.length===progress.run.manifest.length&&progress.batches.every((batch,ordinal)=>batch.index===ordinal)){
              // Coverage is only a hint to call the original replay/source/author/lock-protected completion transaction.
              try{await store.complete(key,hostFor(key));completed++;}catch(error){if(error instanceof ComplianceError&&['CONFLICT','INCOMPLETE'].includes(error.code))waiting++;else throw error;}
            }else waiting++;
          }
        }catch{if(signal?.aborted)break;errors++;}
      }
      return Object.freeze({visited,executed,completed,waiting,errors});
    }finally{busy=false;}
  }
  return Object.freeze({round,async run(signal:AbortSignal){let rounds=0,errors=0;while(!signal.aborted){const result=await round(signal);rounds++;errors+=result.errors;await pause(signal,settings.pollMs);}return {reason:'stopped' as const,rounds,errors};}});
}
