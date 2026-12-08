import {z} from 'zod';
import {Id} from '@camery/script/contracts';
import {ScreenplayProductionCatalogItemSchema} from '@camery/ir/screenplay-production';
import type {PostgresScreenplayProductionStore} from './screenplay-production-store.js';
import {createScreenplayProduction} from './screenplay-production.js';
import type {ScreenplayProductionOptions,ScreenplayProductionProgress} from './screenplay-production.js';
import {ScreenplayProductionKeySchema,captureScreenplayProductionIntent,screenplayProductionDigest} from './screenplay-production-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';

const Scope=ScreenplayProductionKeySchema.omit({productionId:true});
const Settings=z.strictObject({scope:Scope,authorId:Id});
const Page=z.strictObject({items:z.array(ScreenplayProductionCatalogItemSchema).max(20),next:Id.nullable()}).refine(value=>new Set(value.items.map(row=>row.productionId)).size===value.items.length&&(value.next===null||value.items.length===20&&value.next===value.items.at(-1)!.productionId));
type Item=z.infer<typeof ScreenplayProductionCatalogItemSchema>;
type SeedStatus='disabled'|'pending'|'registered'|'conflict'|'unavailable';
export interface ScreenplayProductionHostOptions extends Omit<ScreenplayProductionOptions,'intent'|'intents'>{
  readonly scope:{readonly tenantId:string;readonly projectId:string};readonly authorId:string;
  readonly journal:Pick<PostgresScreenplayProductionStore,'read'|'list'|'put'>;readonly seed?:unknown;
}
/** Bounded discovery of real batches, one per round, always after the original generation worker's recovery round. */
export function createScreenplayProductionHost(options:ScreenplayProductionHostOptions){
  const settings=captureProjectCommand(Settings,{scope:options.scope,authorId:options.authorId},'screenplay production host scope',4096),seed=options.seed===undefined||options.seed===null?null:captureScreenplayProductionIntent(options.seed);
  const read=options.journal.read.bind(options.journal),list=options.journal.list.bind(options.journal),put=options.journal.put.bind(options.journal),resolve=options.identities.resolveProject.bind(options.identities);
  const ports={identities:{resolveProject:resolve},generations:{read:options.generations.read.bind(options.generations),start:options.generations.start.bind(options.generations)},scripts:{read:options.scripts.read.bind(options.scripts),describeSource:options.scripts.describeSource.bind(options.scripts)},proofs:{sourceBinding:options.proofs.sourceBinding.bind(options.proofs),handoff:options.proofs.handoff.bind(options.proofs)},presetFor:options.presetFor.bind(options),hostFor:options.hostFor.bind(options)};
  function owned(intent:ReturnType<typeof captureScreenplayProductionIntent>){if(intent.tenantId!==settings.scope.tenantId||intent.projectId!==settings.scope.projectId||intent.authorId!==settings.authorId)throw new ProjectApplicationError('CONFLICT','screenplay production original host scope');}
  // Linked V3 intents require the API's real upstream proof walk. Legacy seeds cannot assert that proof.
  // Already saved V3 batches remain discoverable below, independently of the optional seed file.
  const seedMatches=seed===null||seed.version!==3&&seed.tenantId===settings.scope.tenantId&&seed.projectId===settings.scope.projectId&&seed.authorId===settings.authorId;
  let seedFinished=seed===null||!seedMatches,seedAttemptedScan=false,seedStatus:SeedStatus=seed===null?'disabled':seedMatches?'pending':'conflict',after:string|undefined,remaining:Item[]=[],endsScan=false,busy=false;
  const result=(progress:Readonly<ScreenplayProductionProgress>|null)=>Object.freeze({progress,seedStatus});
  return Object.freeze({async round(signal?:AbortSignal){
    if(busy)throw new ProjectApplicationError('CONFLICT','concurrent screenplay production discovery');busy=true;const live=()=>signal?.throwIfAborted();
    try{
      live();
      if(!seedFinished&&!seedAttemptedScan&&seed){
        seedAttemptedScan=true;
        try{
          const mapped=await resolve(settings.scope);live();if(projectCommandDigest(mapped.versionKey,4096)!==projectCommandDigest(seed.target,4096))throw new ProjectApplicationError('CONFLICT','screenplay production seed native target');
          const saved=captureScreenplayProductionIntent(await put(seed));live();if(screenplayProductionDigest(saved)!==screenplayProductionDigest(seed))throw new ProjectApplicationError('CONFLICT','screenplay production immutable seed');seedFinished=true;seedStatus='registered';
        }catch(error){
          live();
          // A changed immutable file needs an operator restart; transient seed storage is retried once per scan.
          seedStatus=error instanceof ProjectApplicationError&&error.code==='CONFLICT'?'conflict':'unavailable';if(seedStatus==='conflict')seedFinished=true;
        }
      }
      if(!remaining.length){
        if(endsScan){endsScan=false;after=undefined;seedAttemptedScan=false;return result(null);}
        const page=captureProjectCommand(Page,await list({...settings.scope,authorId:settings.authorId,...(after?{after}:{})}),'screenplay production discovery page',32768);live();
        if(page.next!==null&&page.next===after)throw new ProjectApplicationError('STORAGE_FAILED','screenplay production discovery cursor');remaining=[...page.items];after=page.next??undefined;endsScan=page.next===null;
        if(!remaining.length){endsScan=false;after=undefined;seedAttemptedScan=false;return result(null);}
      }
      const summary=remaining.shift()!,stored=await read({...settings.scope,productionId:summary.productionId});live();if(!stored)throw new ProjectApplicationError('NOT_FOUND','screenplay production discovered original intent');
      const intent=captureScreenplayProductionIntent(stored);owned(intent);
      if(intent.productionId!==summary.productionId||screenplayProductionDigest(intent)!==summary.intentDigest||intent.episodes.length!==summary.totalEpisodes||projectCommandDigest(intent.outline.plan,4096)!==projectCommandDigest(summary.outlinePlan,4096))throw new ProjectApplicationError('STORAGE_FAILED','screenplay production discovery binding');
      return result(await createScreenplayProduction({...ports,intent,intents:{put}}).advance(signal));
    }finally{busy=false;}
  }});
}
