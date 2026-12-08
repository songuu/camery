import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {Id} from '@camery/script/contracts';
import {ScreenplayError} from '@camery/script/screenplay';
import {captureScreenplayGenerationProgress,enqueueScreenplayTask,SCREENPLAY_GENERATION_WORKFLOW,SCREENPLAY_GENERATION_WORKFLOW_VERSION} from '@camery/script/screenplay/node';
import type {PostgresScreenplayGenerationStore,ScreenplayHost,ScreenplayGenerationKey} from '@camery/script/screenplay/node';
import type {DurableStore,DurableWorker} from '@camery/durable';
import {ScreenplayCatalogScopeSchema,ScreenplayRunPageSchema,type ScreenplayRunSummary,type ScreenplayCatalogReader} from './screenplay-catalog.js';

const Settings=z.strictObject({authorId:Id,workerId:Id,pollMs:z.int().min(50).max(60000),runsPerRound:z.int().min(1).max(50)});
const Key=ScreenplayCatalogScopeSchema.extend({runId:Id});
type Store=Pick<PostgresScreenplayGenerationStore,'read'|'isCurrent'>;
export interface ScreenplayHostOptions{
  readonly scope:{readonly tenantId:string;readonly projectId:string};readonly authorId:string;readonly workerId:string;
  readonly store:Store;readonly catalog:ScreenplayCatalogReader;readonly durable:Pick<DurableStore,'get'|'enqueue'>;readonly worker:Pick<DurableWorker,'hasWorkflow'|'runTask'>;
  readonly pollMs?:number;readonly runsPerRound?:number;
  /** Optional proposal coordinator, after original task recovery. Its failure must not stop paid tails. */
  readonly afterRound?:(signal:AbortSignal)=>Promise<void>;
}
function method<T>(input:unknown,name:string):T{
  let owner:unknown=input;for(let depth=0;owner!==null&&depth<8;depth++){const descriptor=Object.getOwnPropertyDescriptor(owner,name);if(descriptor){if(!('value'in descriptor)||typeof descriptor.value!=='function')throw new Error();return descriptor.value.bind(input) as T;}owner=Object.getPrototypeOf(owner);}throw new Error();
}
function field(input:unknown,name:string,optional=false):unknown{const descriptor=Object.getOwnPropertyDescriptor(input,name);if(optional&&descriptor===undefined)return undefined;if(!descriptor||!('value'in descriptor))throw new Error();return descriptor.value;}
/** Deployment delegates one explicitly configured original author in one project; it never derives authority from catalog metadata. */
export function createScreenplayWorkerHost(scopeInput:unknown,authorInput:unknown):(key:Readonly<ScreenplayGenerationKey>)=>ScreenplayHost{
  const scope=Object.freeze(ScreenplayCatalogScopeSchema.parse(snapshotJson(scopeInput,2048))),authorId=Id.parse(snapshotJson(authorInput,1024));
  return input=>{const key=Key.parse(snapshotJson(input,2048));if(key.tenantId!==scope.tenantId||key.projectId!==scope.projectId)throw new ScreenplayError('FORBIDDEN','screenplay worker scope','host');return {actor:{kind:'human',id:authorId},scope,at:new Date().toISOString(),authorize:request=>(request.action==='screenplay:read'||request.action==='screenplay:prepare')&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};};
}
function pause(signal:AbortSignal,milliseconds:number):Promise<void>{if(signal.aborted)return Promise.resolve();return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,milliseconds);signal.addEventListener('abort',done,{once:true});});}

/** All-run scanning preserves original paid tails; it does not select only current or undelivered candidates. */
export function createScreenplayHost(options:ScreenplayHostOptions){
  const captured=(()=>{try{
    const scope=Object.freeze(ScreenplayCatalogScopeSchema.parse(snapshotJson(field(options,'scope'),2048))),settings=Object.freeze(Settings.parse(snapshotJson({authorId:field(options,'authorId'),workerId:field(options,'workerId'),pollMs:field(options,'pollMs',true)??1000,runsPerRound:field(options,'runsPerRound',true)??20},4096)));
    const original=field(options,'store'),tasks=field(options,'durable'),worker=field(options,'worker'),catalog=field(options,'catalog'),store={read:method<Store['read']>(original,'read'),isCurrent:method<Store['isCurrent']>(original,'isCurrent')},durable={get:method<DurableStore['get']>(tasks,'get'),enqueue:method<DurableStore['enqueue']>(tasks,'enqueue')},readPage=method<ScreenplayCatalogReader['list']>(catalog,'list'),runTask=method<DurableWorker['runTask']>(worker,'runTask'),afterRound=field(options,'afterRound',true);
    if(afterRound!==undefined&&typeof afterRound!=='function')throw new Error();
    if(method<DurableWorker['hasWorkflow']>(worker,'hasWorkflow')(SCREENPLAY_GENERATION_WORKFLOW,SCREENPLAY_GENERATION_WORKFLOW_VERSION)!==true)throw new Error();return {scope,settings,store,durable,readPage,runTask,afterRound:afterRound as ScreenplayHostOptions['afterRound'],hostFor:createScreenplayWorkerHost(scope,settings.authorId)};
  }catch{throw new ScreenplayError('INVALID_INPUT','screenplay worker configuration','host');}})();
  const {scope,settings,store,durable,readPage,runTask,hostFor}=captured;let cursor:string|undefined,remaining:ScreenplayRunSummary[]=[],pageEndsScan=false,busy=false;
  async function round(signal?:AbortSignal){
    if(busy)throw new ScreenplayError('CONFLICT','screenplay concurrent round','host');busy=true;let visited=0,executed=0,errors=0;
    const tasks={get:durable.get,enqueue:async(input:Parameters<DurableStore['enqueue']>[0])=>{if(signal?.aborted)throw new ScreenplayError('CONFLICT','screenplay host stopped','host');return durable.enqueue(input);}};
    try{while(visited<settings.runsPerRound&&!signal?.aborted){
      if(!remaining.length){if(pageEndsScan){pageEndsScan=false;cursor=undefined;break;}
        try{const page=ScreenplayRunPageSchema.parse(snapshotJson(await readPage({...scope,...(cursor?{cursor}:{})}),32768));if(page.nextCursor!==null&&(page.items.length===0||page.nextCursor===cursor))throw new Error();remaining=page.items;cursor=page.nextCursor??undefined;pageEndsScan=page.nextCursor===null;if(!remaining.length){pageEndsScan=false;cursor=undefined;break;}}
        catch{throw new ScreenplayError('STORAGE_FAILED','screenplay host catalog','storage');}
      }
      if(signal?.aborted)break;const summary=remaining.shift()!;visited++;
      try{const key={...scope,runId:summary.runId},progress=captureScreenplayGenerationProgress(key,await store.read(key,hostFor(key)));if(signal?.aborted)break;
        if(progress.run.digest!==summary.runDigest)throw new ScreenplayError('STORAGE_FAILED','screenplay catalog run binding','run');if(progress.run.authorId!==settings.authorId)continue;
        const dispatch=await enqueueScreenplayTask(store,tasks,key,hostFor(key));if(signal?.aborted)break;
        // Unknown/reconciling, failed and cancelled tasks remain on their original identity for explicit reconciliation.
        if(dispatch.state==='task'&&['queued','running','waiting'].includes(dispatch.task.status)){const result=await runTask({tenantId:scope.tenantId,taskId:dispatch.task.taskId},settings.workerId);if(result)executed++;}
      }catch{if(signal?.aborted)break;errors++;}
    }return Object.freeze({visited,executed,errors});}finally{busy=false;}
  }
  return Object.freeze({round,async run(signal:AbortSignal){let rounds=0,errors=0;while(!signal.aborted){const result=await round(signal);rounds++;errors+=result.errors;if(!signal.aborted&&captured.afterRound){try{await captured.afterRound(signal);}catch{if(!signal.aborted)errors++;}}await pause(signal,settings.pollMs);}return {reason:'stopped' as const,rounds,errors};}});
}
