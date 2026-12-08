import {z} from 'zod';
import {Hash,Id} from '@camery/script/contracts';
import {AdaptationProductionKeySchema,adaptationProductionDigest,adaptationProductionIdentity,captureAdaptationProductionIntent} from './adaptation-production-contracts.js';
import {createAdaptationProduction} from './adaptation-production.js';
import type {AdaptationProductionOptions,AdaptationProductionProgress} from './adaptation-production.js';
import type {PostgresAdaptationProductionStore} from './adaptation-production-store.js';
import {captureProjectCommand} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';

const Scope=AdaptationProductionKeySchema.omit({productionId:true});
const Settings=z.strictObject({scope:Scope,authorId:Id,pollMs:z.int().min(50).max(60000),seedUnavailable:z.boolean()});
const Item=z.strictObject({productionId:Id,intentDigest:Hash,bibleRunId:Id,outlineRunId:Id});
const Page=z.strictObject({items:z.array(Item).max(20),next:Id.nullable()}).refine(value=>new Set(value.items.map(row=>row.productionId)).size===value.items.length&&(value.next===null||value.items.length===20&&value.next===value.items.at(-1)!.productionId));
export type AdaptationProductionSeedStatus='disabled'|'pending'|'registered'|'conflict'|'unavailable';
export interface AdaptationProductionHostRound{readonly progress:Readonly<AdaptationProductionProgress>|null;readonly seedStatus:AdaptationProductionSeedStatus}
export interface AdaptationProductionHostOptions extends Omit<AdaptationProductionOptions,'intent'|'intents'>{
  readonly scope:{readonly tenantId:string;readonly projectId:string};readonly authorId:string;
  readonly journal:Pick<PostgresAdaptationProductionStore,'read'|'list'|'put'>;
  readonly seed?:unknown;readonly seedUnavailable?:boolean;readonly pollMs?:number;
  /** Receives bounded metadata. Notification failures are counted separately and cannot stop batch discovery. */
  readonly onObservation?:(round:Readonly<AdaptationProductionHostRound>)=>void;
  readonly onRoundUnavailable?:()=>void;
}
function wait(signal:AbortSignal,milliseconds:number):Promise<void>{
  if(signal.aborted)return Promise.resolve();
  return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};const timer=setTimeout(done,milliseconds);signal.addEventListener('abort',done,{once:true});});
}
/** Only batch discovery and original run creation. Independent domain workers own tasks, paid calls and recovery. */
export function createAdaptationProductionHost(options:AdaptationProductionHostOptions){
  const settings=captureProjectCommand(Settings,{scope:options.scope,authorId:options.authorId,pollMs:options.pollMs??1000,seedUnavailable:options.seedUnavailable??false},'adaptation production host scope',4096);
  const seed=options.seed===undefined||options.seed===null?null:captureAdaptationProductionIntent(options.seed);
  if(seed&&settings.seedUnavailable)throw new ProjectApplicationError('INVALID_INPUT','ambiguous adaptation production seed');
  const read=options.journal.read.bind(options.journal),list=options.journal.list.bind(options.journal),put=options.journal.put.bind(options.journal);
  const ports={bible:{read:options.bible.read.bind(options.bible),isCurrent:options.bible.isCurrent.bind(options.bible),start:options.bible.start.bind(options.bible)},
    outlines:{read:options.outlines.read.bind(options.outlines),getBrief:options.outlines.getBrief.bind(options.outlines),start:options.outlines.start.bind(options.outlines)},
    biblePresetFor:options.biblePresetFor.bind(options),outlinePresetFor:options.outlinePresetFor.bind(options)};
  const observation=options.onObservation?.bind(options),unavailable=options.onRoundUnavailable?.bind(options);
  const owned=(intent:ReturnType<typeof captureAdaptationProductionIntent>)=>intent.tenantId===settings.scope.tenantId&&intent.projectId===settings.scope.projectId&&intent.authorId===settings.authorId;
  const seedMatches=seed===null||owned(seed);
  let seedFinished=seed===null||!seedMatches,seedAttemptedScan=false,seedStatus:AdaptationProductionSeedStatus=settings.seedUnavailable?'unavailable':seed===null?'disabled':seedMatches?'pending':'conflict';
  let after:string|undefined,remaining:z.infer<typeof Item>[]=[],endsScan=false,busy=false,running=false;
  const result=(progress:Readonly<AdaptationProductionProgress>|null):Readonly<AdaptationProductionHostRound>=>Object.freeze({progress,seedStatus});
  async function advance(signal?:AbortSignal):Promise<Readonly<AdaptationProductionHostRound>>{
    if(busy)throw new ProjectApplicationError('CONFLICT','concurrent adaptation production discovery');busy=true;const live=()=>signal?.throwIfAborted();
    try{
      live();
      if(seed&&!seedFinished&&!seedAttemptedScan){
        seedAttemptedScan=true;
        try{
          const saved=captureAdaptationProductionIntent(await put(seed));live();
          if(adaptationProductionDigest(saved)!==adaptationProductionDigest(seed))throw new ProjectApplicationError('CONFLICT','adaptation production immutable seed');
          seedFinished=true;seedStatus='registered';
        }catch(error){
          live();seedStatus=error instanceof ProjectApplicationError&&error.code==='CONFLICT'?'conflict':'unavailable';
          if(seedStatus==='conflict')seedFinished=true;
        }
      }
      if(!remaining.length){
        if(endsScan){endsScan=false;after=undefined;seedAttemptedScan=false;return result(null);}
        const page=captureProjectCommand(Page,await list({...settings.scope,authorId:settings.authorId,...(after?{after}:{})}),'adaptation production discovery page',32768);live();
        if(page.next!==null&&page.next===after)throw new ProjectApplicationError('STORAGE_FAILED','adaptation production discovery cursor');
        remaining=[...page.items];after=page.next??undefined;endsScan=page.next===null;
        if(!remaining.length){endsScan=false;after=undefined;seedAttemptedScan=false;return result(null);}
      }
      // Shift before the read: one failing batch cannot starve the rest of an already captured page.
      const summary=remaining.shift()!,stored=await read({...settings.scope,productionId:summary.productionId});live();
      if(!stored)throw new ProjectApplicationError('NOT_FOUND','adaptation production discovered original intent');
      const intent=captureAdaptationProductionIntent(stored),identity=adaptationProductionIdentity(intent);
      if(!owned(intent)||intent.productionId!==summary.productionId||adaptationProductionDigest(intent)!==summary.intentDigest||identity.bibleRunId!==summary.bibleRunId||identity.outlineRunId!==summary.outlineRunId)throw new ProjectApplicationError('STORAGE_FAILED','adaptation production discovery binding');
      return result(await createAdaptationProduction({...ports,intent,intents:{read,put}}).advance(signal));
    }finally{busy=false;}
  }
  return Object.freeze({async round(signal?:AbortSignal){
    if(running)throw new ProjectApplicationError('CONFLICT','adaptation production loop already running');return advance(signal);
  },async run(signal:AbortSignal){
    if(running||busy)throw new ProjectApplicationError('CONFLICT','concurrent adaptation production loop');running=true;
    let rounds=0,errors=0,notificationErrors=0,errorReported=false;
    try{
      while(!signal.aborted){
        rounds++;
        try{
          const round=await advance(signal);if(signal.aborted)break;errorReported=false;
          // Diagnostics are observers: a broken sink cannot turn a committed run into failed business work.
          try{observation?.(round);}catch{notificationErrors++;}
        }catch{
          if(signal.aborted)break;errors++;
          if(!errorReported){try{unavailable?.();}catch{notificationErrors++;}errorReported=true;}
        }
        await wait(signal,settings.pollMs);
      }
      return Object.freeze({reason:'stopped' as const,rounds,errors,notificationErrors});
    }finally{running=false;}
  }});
}
