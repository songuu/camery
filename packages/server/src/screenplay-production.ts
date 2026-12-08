import {ScreenplayError} from '@camery/script/screenplay/contracts';
import type {ScreenplayContext} from '@camery/script/screenplay/contracts';
import {captureScreenplayGenerationProgress} from '@camery/script/screenplay/node';
import type {PostgresScreenplayStore,PostgresScreenplayGenerationStore,ScreenplayGenerationProgress,ScreenplayHost,ScreenplayGenerationKey,ScreenplaySource} from '@camery/script/screenplay/node';
import type {PostgresProjectIdentityStore} from './projects/identity-map.js';
import type {PostgresScreenplayAdoptionSource} from './projects/screenplay-adoption-source.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {projectCommandDigest} from './projects/project-command-data.js';
import type {ScreenplayModelRuntime} from './screenplay-runtime.js';
import type {PostgresScreenplayProductionStore} from './screenplay-production-store.js';
import {captureScreenplayProductionIntent,screenplayProductionDigest,screenplayProductionEpisodeIdentity} from './screenplay-production-contracts.js';
import type {ScreenplayProductionIntent} from './screenplay-production-contracts.js';

type Handoff=Awaited<ReturnType<PostgresScreenplayAdoptionSource['handoff']>>;
type Previous=NonNullable<Handoff['adopted']>;
type Episode=ScreenplayProductionIntent['episodes'][number];
export type ScreenplayProductionState='awaiting_start'|'generation_created'|'awaiting_generation'|'awaiting_review'|'awaiting_native_adoption'|'awaiting_handoff'|'awaiting_ledger_adoption'|'handoff_ready'|'scripts_and_ledgers_ready';
export interface ScreenplayProductionEpisodeProgress{
  readonly episodeId:string;readonly number:number;readonly runId:string;readonly candidateId:string;
  readonly state:ScreenplayProductionState;readonly runDigest:string|null;readonly preparationDigest:string|null;
  readonly reviewDigest:string|null;readonly changeId:string|null;readonly scriptReceiptDigest:string|null;readonly previousDigest:string|null;
}
export interface ScreenplayProductionProgress{
  readonly productionId:string;readonly intentDigest:string;readonly observation:'snapshot_at_read';readonly state:ScreenplayProductionState;
  readonly qualityReview:'not_loaded';readonly complianceReview:'not_loaded';
  readonly completedEpisodes:number;readonly totalEpisodes:number;readonly episodes:readonly ScreenplayProductionEpisodeProgress[];
}
export interface ScreenplayProductionReadOptions{
  readonly intent:unknown;
  readonly identities:Pick<PostgresProjectIdentityStore,'resolveProject'>;
  readonly generations:Pick<PostgresScreenplayGenerationStore,'read'>;
  readonly scripts:Pick<PostgresScreenplayStore,'read'>;
  readonly proofs:Pick<PostgresScreenplayAdoptionSource,'sourceBinding'|'handoff'>;
  readonly hostFor:(key:Readonly<ScreenplayGenerationKey>)=>ScreenplayHost;
}
export interface ScreenplayProductionOptions extends ScreenplayProductionReadOptions{
  readonly intents:Pick<PostgresScreenplayProductionStore,'put'>;
  readonly generations:Pick<PostgresScreenplayGenerationStore,'read'|'start'>;
  readonly scripts:Pick<PostgresScreenplayStore,'read'|'describeSource'>;
  readonly presetFor:ScreenplayModelRuntime['presetFor'];
}
const same=(left:unknown,right:unknown)=>projectCommandDigest(left,67108864)===projectCommandDigest(right,67108864);
function conflict(operation:string):never{throw new ProjectApplicationError('CONFLICT','screenplay production '+operation);}
function missingRun(error:unknown):boolean{return error instanceof ScreenplayError&&error.code==='NOT_FOUND'&&error.operation==='screenplay generation storage'&&error.path==='run';}
function sourceBinding(intent:ScreenplayProductionIntent,episode:Episode,context:ScreenplayContext,previous:Previous|null,source:ScreenplaySource){
  const actual=context.episode;
  if(context.projectId!==intent.target.projectId||context.packageId!==intent.packageId||actual.id!==episode.id||actual.version!==episode.version||actual.number!==episode.number||!same(context.outline.plan,intent.outline.plan)||context.outline.sourceDigest!==intent.outline.sourceDigest||!same(context.outline.episodePlan,episode.episodePlan)||!same(context.rules,intent.rules))conflict('frozen writing intent');
  const prefix=context.nativeContext.episodes.slice(0,intent.episodes.length);
  if(prefix.length!==intent.episodes.length||prefix.some((row,index)=>{const expected=intent.episodes[index]!;return row.id!==expected.id||row.version!==expected.version||row.number!==expected.number;}))conflict('native episode order');
  if(previous===null?context.previous!==null:context.previous?.proofDigest!==previous.digest)conflict('exact adopted predecessor');
  // Only the first generation uses the launch snapshot; later heads legitimately advance through script/ledger adoption.
  if(intent.version!==1&&episode.number===1&&(source.native.snapshotRevision!==intent.launch.expectedSnapshotRevision||source.native.packageDigest!==intent.launch.expectedPackageDigest||source.contextDigest!==intent.launch.expectedContextDigest))conflict('original first-episode launch source');
}

/** Shared proof walk. The observation path has no journal/start/source-preparation/model ports. */
function productionProjection(options:ScreenplayProductionReadOptions,writing?:ScreenplayProductionOptions){
  const intent=captureScreenplayProductionIntent(options.intent),intentDigest=screenplayProductionDigest(intent);
  const resolve=options.identities.resolveProject.bind(options.identities),read=options.generations.read.bind(options.generations),script=options.scripts.read.bind(options.scripts),binding=options.proofs.sourceBinding.bind(options.proofs),handoff=options.proofs.handoff.bind(options.proofs),hostFor=options.hostFor.bind(options);
  const mutation=writing?{put:writing.intents.put.bind(writing.intents),start:writing.generations.start.bind(writing.generations),describe:writing.scripts.describeSource.bind(writing.scripts),presetFor:writing.presetFor.bind(writing)}:null;
  let busy=false;
  async function advance(signal?:AbortSignal):Promise<Readonly<ScreenplayProductionProgress>>{
    if(busy)throw new ProjectApplicationError('CONFLICT','concurrent screenplay production round');busy=true;
    const live=()=>signal?.throwIfAborted(),scope={tenantId:intent.tenantId,projectId:intent.projectId};
    const episodes:ScreenplayProductionEpisodeProgress[]=[];
    function result(state:ScreenplayProductionState){return Object.freeze({productionId:intent.productionId,intentDigest,observation:'snapshot_at_read' as const,state,qualityReview:'not_loaded' as const,complianceReview:'not_loaded' as const,completedEpisodes:episodes.filter(row=>row.state==='handoff_ready').length,totalEpisodes:intent.episodes.length,episodes:Object.freeze(episodes)});}
    function host(key:ScreenplayGenerationKey){const actual=hostFor(key);if(actual.actor.id!==intent.authorId||actual.scope.tenantId!==intent.tenantId||actual.scope.projectId!==intent.projectId)throw new ScreenplayError('FORBIDDEN','production original author','host');return actual;}
    try{
      live();const mapped=await resolve(scope);live();if(!same(mapped.versionKey,intent.target))conflict('registered native target');
      // Persist the whole batch before the first generation; edited restart configuration cannot mint replacement runs.
      if(mutation&&screenplayProductionDigest(await mutation.put(intent))!==intentDigest)conflict('stored intent');live();let previous:Previous|null=null;
      for(const episode of intent.episodes){
        live();const identity=screenplayProductionEpisodeIdentity(intent,episode.id),key={...scope,runId:identity.runId};let progress:ScreenplayGenerationProgress|null=null;
        try{progress=captureScreenplayGenerationProgress(key,await read(key,host(key)));}catch(error){if(!missingRun(error))throw error;}live();
        if(!progress){
          if(!mutation){episodes.push(Object.freeze({episodeId:episode.id,number:episode.number,...identity,state:'awaiting_start',runDigest:null,preparationDigest:null,reviewDigest:null,changeId:null,scriptReceiptDigest:null,previousDigest:null}));return result('awaiting_start');}
          const preset=mutation.presetFor(intent.projectId);if(!preset||!same(preset.execution,intent.execution))throw new ScreenplayError('INCOMPLETE','production execution profile unavailable','execution');
          const source=await mutation.describe({scope,target:intent.target,episodeId:episode.id,rules:intent.rules},host(key));live();sourceBinding(intent,episode,source.context,previous,source.source);
          if(!same(source.source.native.target,intent.target)||source.previous?.digest!==(previous?.digest))conflict('native source predecessor');
          const run=await mutation.start({key,candidateId:identity.candidateId,target:intent.target,episodeId:episode.id,expectedSnapshotRevision:source.source.native.snapshotRevision,expectedPackageDigest:source.source.native.packageDigest,expectedContextDigest:source.source.contextDigest,rules:intent.rules,notes:intent.notes,execution:intent.execution},host(key));
          if(run.authorId!==intent.authorId||run.runId!==identity.runId||run.candidateId!==identity.candidateId)conflict('created original run');
          episodes.push(Object.freeze({episodeId:episode.id,number:episode.number,...identity,state:'generation_created',runDigest:run.digest,preparationDigest:null,reviewDigest:null,changeId:null,scriptReceiptDigest:null,previousDigest:null}));
          return result('generation_created');
        }
        const {run,delivery}=progress;
        if(run.authorId!==intent.authorId||run.candidateId!==identity.candidateId||!same(run.source.native.target,intent.target)||!same(run.notes,intent.notes)||!same(run.execution,intent.execution))conflict('original generation intent');
        sourceBinding(intent,episode,run.context,previous,run.source);
        if(run.previous?.digest!==previous?.digest)conflict('original generation predecessor');
        const base={episodeId:episode.id,number:episode.number,...identity,runDigest:run.digest,preparationDigest:delivery?.preparationDigest??null,reviewDigest:null,changeId:null,scriptReceiptDigest:null,previousDigest:null};
        if(!delivery){episodes.push(Object.freeze({...base,state:'awaiting_generation'}));return result('awaiting_generation');}
        const reviewed=await script(delivery.candidateKey,host(key));live();
        if(reviewed.preparation.digest!==delivery.preparationDigest||!same(reviewed.preparation.key,delivery.candidateKey)||!same(reviewed.preparation.source,run.source)||reviewed.preparation.authorId!==intent.authorId)conflict('delivered human review source');
        // Adoption advances the head. A historical human review remains real when current=false.
        if(!reviewed.review){episodes.push(Object.freeze({...base,state:'awaiting_review'}));return result('awaiting_review');}
        const reviewedBase={...base,reviewDigest:reviewed.review.digest},native=await binding({key:delivery.candidateKey,target:intent.target},host(key));live();
        if(!native){episodes.push(Object.freeze({...reviewedBase,state:'awaiting_native_adoption'}));return result('awaiting_native_adoption');}
        if(!same(native.key,delivery.candidateKey)||!same(native.mapping.target,intent.target)||native.mapping.reviewDigest!==reviewed.review.digest)conflict('original native intention');
        const changeId=native.mapping.request.id;let proof:Handoff;
        try{proof=await handoff({scope,target:intent.target,changeId},host(key));}
        catch(error){if(!(error instanceof ScreenplayError&&error.code==='INCOMPLETE'))throw error;episodes.push(Object.freeze({...reviewedBase,changeId,state:'awaiting_handoff'}));return result('awaiting_handoff');}live();
        if(!same(proof.script.key,delivery.candidateKey)||!same(proof.script.target,intent.target)||proof.script.changeId!==changeId||proof.script.reviewDigest!==reviewed.review.digest||proof.script.scope.id!==episode.id)conflict('actual screenplay handoff');
        if(proof.state!=='handoff_ready'||!proof.adopted){episodes.push(Object.freeze({...reviewedBase,changeId,scriptReceiptDigest:proof.script.digest,state:'awaiting_ledger_adoption'}));return result('awaiting_ledger_adoption');}
        previous=proof.adopted;
        episodes.push(Object.freeze({...reviewedBase,changeId,scriptReceiptDigest:proof.script.digest,previousDigest:previous.digest,state:'handoff_ready'}));
      }
      return result('scripts_and_ledgers_ready');
    }finally{busy=false;}
  }
  return advance;
}
/** Sequential proposal coordination only. The original worker remains the sole execution/paid-call owner. */
export function createScreenplayProduction(options:ScreenplayProductionOptions){return Object.freeze({advance:productionProjection(options,options)});}
/** Read actual proofs from an already stored intent; never freezes a batch or starts a generation. */
export function observeScreenplayProduction(options:ScreenplayProductionReadOptions,signal?:AbortSignal){return productionProjection(options)(signal);}
