import {z} from 'zod';
import {freeze} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import type {DurableStore,DurableWorker,Task} from '@camery/durable';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendDateSchema,TrendDigestConfigSchema,type TrendDigestConfig} from '@camery/ir/trends';
import {TrendsError,type TrendDigestStore} from './contracts.js';
import {digestIdentity,trendConfig,trendDigest,trendInstant} from './data.js';
import {digestDueAt,nextTrendDate,trendDayWindow} from './time.js';
import {startTrendDigestSchedule,TREND_DIGEST_WORKFLOW} from './workflow.js';

export const TREND_DIGEST_SCHEDULE_BYTES=266240;
export const TrendDigestScheduleSeedSchema=z.strictObject({firstDate:TrendDateSchema,config:TrendDigestConfigSchema});
export interface TrendDigestScheduleSeed{readonly firstDate:string;readonly config:TrendDigestConfig}
export function captureTrendDigestSchedule(input:unknown):Readonly<TrendDigestScheduleSeed>{
  try{
    const value=TrendDigestScheduleSeedSchema.parse(snapshotJson(input,TREND_DIGEST_SCHEDULE_BYTES,16384)),config=trendConfig(value.config);
    trendDayWindow(value.firstDate,config.timeZone);
    return freeze({firstDate:value.firstDate,config});
  }catch{throw new TrendsError('INVALID_INPUT','digest scheduler pinned configuration');}
}

export interface TrendDigestHostObservation{
  readonly state:'progress'|'waiting'|'blocked'|'disabled'|'stopped'|'error';
  readonly date:string;readonly taskId:string;readonly visited:number;readonly executed:number;
  readonly taskStatus?:Task['status'];readonly reason?:'not_due'|'lease_or_retry';readonly code?:string;
}
export interface TrendDigestHostOptions{
  readonly tenantId:string;readonly workerId:string;readonly schedule:TrendDigestScheduleSeed;
  readonly store:Pick<TrendDigestStore,'startSchedule'|'isScheduleEnabled'>;readonly durable:Pick<DurableStore,'get'|'enqueue'>;
  readonly worker:Pick<DurableWorker,'hasWorkflow'|'runTask'>;
  readonly pollMs?:number;readonly datesPerRound?:number;readonly now?:()=>string;
  readonly onObservation?:(value:TrendDigestHostObservation)=>unknown;
}
const Settings=z.strictObject({tenantId:IntakeIdSchema,workerId:IntakeIdSchema,pollMs:z.int().min(50).max(60000),datesPerRound:z.int().min(1).max(100)});
const Completion=z.strictObject({kind:z.enum(['delivered','disabled']),digestId:z.string().regex(/^digest_[a-f0-9]{64}$(?![\s\S])/)});
function pause(signal:AbortSignal,milliseconds:number):Promise<void>{
  if(signal.aborted)return Promise.resolve();
  return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,milliseconds);signal.addEventListener('abort',done,{once:true});});
}

/** Follows only this pinned original chain; no shared-queue claim, replacement identity or task reconciliation. */
export function createTrendDigestHost(options:TrendDigestHostOptions){
  const settings=freeze(Settings.parse(snapshotJson({tenantId:options.tenantId,workerId:options.workerId,pollMs:options.pollMs??1000,datesPerRound:options.datesPerRound??20},4096))),schedule=captureTrendDigestSchedule(options.schedule);
  const startSchedule=options.store.startSchedule.bind(options.store),isScheduleEnabled=options.store.isScheduleEnabled.bind(options.store),get=options.durable.get.bind(options.durable),enqueue=options.durable.enqueue.bind(options.durable),runTask=options.worker.runTask.bind(options.worker),now=options.now??(()=>new Date().toISOString()),notify=options.onObservation,configHash=trendDigest(schedule.config);
  if(!options.worker.hasWorkflow(TREND_DIGEST_WORKFLOW.name,TREND_DIGEST_WORKFLOW.version))throw new TrendsError('INVALID_INPUT','digest scheduler workflow registration');
  let date=schedule.firstDate,bootstrapped=false,busy=false;
  const taskId=()=>digestIdentity(settings.tenantId,date,schedule.config.version);
  const captureTask=(task:Task):Task=>{
    if(task.tenantId!==settings.tenantId||task.taskId!==taskId()||task.workflow!==TREND_DIGEST_WORKFLOW.name||task.version!==TREND_DIGEST_WORKFLOW.version||task.maxAttempts!==100
      ||trendDigest(task.input)!==trendDigest({tenantId:settings.tenantId,date,config:schedule.config}))throw new TrendsError('STORAGE_FAILED','digest scheduler original task binding');
    return task;
  };
  async function round(signal?:AbortSignal):Promise<TrendDigestHostObservation>{
    if(busy)throw new TrendsError('INVALID_INPUT','concurrent digest scheduler round');busy=true;let visited=0,executed=0;
    const observation=(state:TrendDigestHostObservation['state'],extra:Partial<TrendDigestHostObservation>={}):TrendDigestHostObservation=>freeze({state,date,taskId:taskId(),visited,executed,...extra});
    const beforeWrite=()=>{if(signal?.aborted)throw new TrendsError('INVALID_INPUT','digest scheduler stopped before write');};
    try{
      if(signal?.aborted)return observation('stopped');
      const at=trendInstant(now());let task:Task|undefined;
      if(!bootstrapped){
        task=captureTask(await startTrendDigestSchedule({startSchedule:async(...args)=>{beforeWrite();return startSchedule(...args);}},{enqueue:async input=>{beforeWrite();return enqueue(input);}},settings.tenantId,schedule.config,schedule.firstDate,()=>at));
        bootstrapped=true;
      }
      while(!signal?.aborted&&visited<settings.datesPerRound){
        const stored=task??await get({tenantId:settings.tenantId,taskId:taskId()});task=undefined;
        if(signal?.aborted)return observation('stopped');
        if(!stored)throw new TrendsError('STORAGE_FAILED','digest scheduler original next task missing');
        let selected=captureTask(stored);visited++;
        if(selected.status!=='succeeded'){
          if(['failed','cancelled','reconciling'].includes(selected.status))return observation('blocked',{taskStatus:selected.status});
          if(!['queued','running','waiting'].includes(selected.status))throw new TrendsError('STORAGE_FAILED','digest scheduler original task status');
          if(digestDueAt(date,schedule.config).getTime()>Date.parse(at))return observation('waiting',{taskStatus:selected.status,reason:'not_due'});
          if(signal?.aborted)return observation('stopped');
          const result=await runTask({tenantId:settings.tenantId,taskId:taskId()},settings.workerId);
          if(result)executed++;
          // Graceful stop waits for the original attempt and its durable publication/chaining tail.
          if(signal?.aborted)return observation('stopped');
          if(!result)return observation('waiting',{taskStatus:selected.status,reason:'lease_or_retry'});
          selected=captureTask(result);
          if(selected.status!=='succeeded')return observation(['failed','cancelled','reconciling'].includes(selected.status)?'blocked':'waiting',{taskStatus:selected.status,reason:'lease_or_retry'});
        }
        const completion=Completion.safeParse(snapshotJson(selected.output,2048));
        if(!completion.success||completion.data.digestId!==taskId())throw new TrendsError('STORAGE_FAILED','digest scheduler completion pointer');
        if(completion.data.kind==='disabled')return observation('disabled',{taskStatus:selected.status});
        // A delivered publication can legitimately have no successor if its schedule stopped before chaining.
        if(!await isScheduleEnabled(settings.tenantId,schedule.config.version,configHash))return observation('disabled',{taskStatus:selected.status});
        if(signal?.aborted)return observation('stopped');
        // An enabled successful workflow enqueues the next local day before success. Missing records are errors.
        date=nextTrendDate(date,schedule.config.timeZone);
      }
      return observation(signal?.aborted?'stopped':'progress');
    }finally{busy=false;}
  }
  return Object.freeze({round,async run(signal:AbortSignal){
    let rounds=0,errors=0,notificationErrors=0,lastObservation='';
    while(!signal.aborted){
      let value:TrendDigestHostObservation;
      try{value=await round(signal);}catch(error){if(signal.aborted)break;errors++;value=freeze({state:'error',date,taskId:taskId(),visited:0,executed:0,code:error instanceof TrendsError?error.code:'STORAGE_FAILED'});}
      rounds++;
      const key=JSON.stringify({state:value.state,date:value.date,taskStatus:value.taskStatus,reason:value.reason,code:value.code});
      if(notify&&key!==lastObservation){try{await notify(value);lastObservation=key;}catch{notificationErrors++;}}
      if(value.state==='disabled')return freeze({reason:'disabled' as const,rounds,errors,notificationErrors});
      await pause(signal,settings.pollMs);
    }
    return freeze({reason:'stopped' as const,rounds,errors,notificationErrors});
  }});
}
