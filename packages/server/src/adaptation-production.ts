import {z} from 'zod';
import {Pin} from '@camery/methods';
import {BibleError,ChunkPlanSchema,Hash,Id,SourceIdentitySchema} from '@camery/bible';
import {bibleRunDigest,ExecutionSchema,executionForChunks,RunKeySchema} from '@camery/bible/node';
import type {BibleProgress,BibleRun,BibleRunKey,BibleStore} from '@camery/bible/node';
import {OutlineError} from '@camery/script/outline/contracts';
import type {OutlineSourceSnapshot} from '@camery/script/outline/contracts';
import {captureOutlineProgress,captureStoredOutlineSource,outlineExecution,validateOutlineBrief,validateOutlineRun} from '@camery/script/outline/node';
import type {OutlineProgress,OutlineRun,OutlineStore} from '@camery/script/outline/node';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {adaptationProductionDigest,adaptationProductionIdentity,captureAdaptationProductionIntent} from './adaptation-production-contracts.js';
import type {AdaptationProductionIntent} from './adaptation-production-contracts.js';
import type {PostgresAdaptationProductionStore} from './adaptation-production-store.js';
import type {BibleModelRuntime} from './bible-runtime.js';
import type {OutlineModelRuntime} from './outline-runtime.js';
import type {AdaptationProductionReadState} from '@camery/ir/adaptation-production';

export type AdaptationProductionState=AdaptationProductionReadState|'awaiting_freeze'|'bible_created'|'outline_created';
export interface AdaptationProductionProgress{
  readonly productionId:string;readonly intentDigest:string;readonly observation:'snapshot_at_read';readonly state:AdaptationProductionState;
  readonly bibleRunId:string;readonly outlineRunId:string;readonly bibleRunDigest:string|null;readonly bibleCandidateDigest:string|null;readonly bibleReviewDigest:string|null;
  readonly outlineRunDigest:string|null;readonly outlineCandidateDigest:string|null;readonly outlineReviewDigest:string|null;
  readonly sourceCurrent:'not_loaded'|'current'|'changed';readonly briefCurrent:'not_loaded'|'current'|'changed';
  readonly nativeAdoption:'not_loaded';readonly screenplayProduction:'not_loaded';readonly qualityReview:'not_loaded';readonly complianceReview:'not_loaded';
}
export interface AdaptationProductionReadOptions{
  readonly intent:unknown;
  readonly intents:Pick<PostgresAdaptationProductionStore,'read'>;
  /** Trusted domain stores must reconstruct the saved source, chunks, candidate and human review audit. */
  readonly bible:Pick<BibleStore,'read'|'isCurrent'>;
  readonly outlines:Pick<OutlineStore,'read'|'getBrief'>;
}
export interface AdaptationProductionOptions extends AdaptationProductionReadOptions{
  readonly intents:Pick<PostgresAdaptationProductionStore,'read'|'put'>;
  readonly bible:Pick<BibleStore,'read'|'isCurrent'|'start'>;
  readonly outlines:Pick<OutlineStore,'read'|'getBrief'|'start'>;
  readonly biblePresetFor:BibleModelRuntime['presetFor'];
  readonly outlinePresetFor:OutlineModelRuntime['presetFor'];
}

const same=(left:unknown,right:unknown)=>projectCommandDigest(left,2097152)===projectCommandDigest(right,2097152);
function conflict(operation:string):never{throw new ProjectApplicationError('CONFLICT','adaptation production '+operation);}
const BibleRunProjection=RunKeySchema.extend({source:SourceIdentitySchema,plan:ChunkPlanSchema,method:Pin,execution:ExecutionSchema,digest:Hash,createdAt:z.iso.datetime({precision:3})});
const BibleReviewProjection=z.strictObject({status:z.enum(['confirmed','rejected']),source:SourceIdentitySchema,candidateDigest:Hash,actorId:Id,at:z.iso.datetime({precision:3}),digest:Hash});
const BibleCandidateProjection=z.strictObject({digest:Hash,planDigest:Hash,method:Pin});

/** Do not copy or cap the whole source at the small intent boundary. The domain store validates its actual text. */
function captureRun(intent:AdaptationProductionIntent,key:BibleRunKey,input:BibleRun){
  const run=captureProjectCommand(BibleRunProjection,{...input,source:input.source.source},'adaptation original Bible run',2097152);
  const execution=executionForChunks(run.execution,run.plan.chunks.length),source=run.source;
  if(run.tenantId!==key.tenantId||run.projectId!==key.projectId||run.runId!==key.runId||source.tenantId!==key.tenantId||source.projectId!==key.projectId||!same(source,run.plan.source)
    ||source.documentId!==intent.source.documentId||source.kind!==intent.source.kind||source.revision!==intent.source.expectedRevision||source.sourceDigest!==intent.source.expectedSourceDigest
    ||!same(run.method,intent.bible.method)||!same(execution,intent.bible.execution)||run.plan.maxCharacters!==intent.bible.chunkLimits.maxCharacters||run.plan.maxBytes!==intent.bible.chunkLimits.maxBytes
    ||bibleRunDigest(run.plan,run.method,execution)!==run.digest)conflict('original Bible intent');
  return run;
}
function captureBible(intent:AdaptationProductionIntent,key:BibleRunKey,progress:BibleProgress){
  const run=captureRun(intent,key,progress.run);
  const candidate=progress.candidate===null?null:captureProjectCommand(BibleCandidateProjection,{digest:progress.candidate.digest,planDigest:progress.candidate.plan.digest,method:progress.candidate.method},'adaptation original Bible candidate',8192);
  const review=progress.review===null?null:captureProjectCommand(BibleReviewProjection,{status:progress.review.status,source:progress.review.source,candidateDigest:progress.review.candidateDigest,actorId:progress.review.actorId,at:progress.review.at,digest:progress.review.digest},'adaptation original Bible review',8192);
  if(candidate&&(candidate.planDigest!==run.plan.digest||!same(candidate.method,run.method)))conflict('original Bible candidate');
  if(review&&(!candidate||review.candidateDigest!==candidate.digest||!same(review.source,run.source)))conflict('original Bible review');
  // This projection consumes a trusted store's reconstructed review; a digest supplied by a caller cannot approve it.
  const source=review?.status==='confirmed'?captureStoredOutlineSource({...key,kind:'bible',runDigest:run.digest,documentId:run.source.documentId,revision:run.source.revision,sourceDigest:run.source.sourceDigest,reviewDigest:review.digest},progress):null;
  return Object.freeze({run,candidate,review,source});
}
function bindOutline(intent:AdaptationProductionIntent,run:OutlineRun,source:OutlineSourceSnapshot){
  if(run.brief.briefId!==intent.outline.briefId||run.brief.revision!==intent.outline.expectedRevision||run.brief.digest!==intent.outline.expectedBriefDigest||!same(run.execution,intent.outline.execution)||run.source.digest!==source.digest||!same(run.source.descriptor,source.descriptor))conflict('original outline intent');
}
function missingBible(error:unknown){return error instanceof BibleError&&error.code==='NOT_FOUND'&&error.operation==='run';}
function missingOutline(error:unknown){return error instanceof OutlineError&&error.code==='NOT_FOUND'&&error.operation==='outline run'&&error.path==='run';}

/** Recover both original keys before considering fresh inputs. No task, model or human-approval ports are held here. */
function projection(options:AdaptationProductionReadOptions,writing?:AdaptationProductionOptions){
  const intent=captureAdaptationProductionIntent(options.intent),intentDigest=adaptationProductionDigest(intent),identity=adaptationProductionIdentity(intent);
  const scope=Object.freeze({tenantId:intent.tenantId,projectId:intent.projectId}),journalKey=Object.freeze({...scope,productionId:intent.productionId});
  const bibleKey=Object.freeze({...scope,runId:identity.bibleRunId}),outlineKey=Object.freeze({...scope,runId:identity.outlineRunId});
  const journal=options.intents.read.bind(options.intents),readBible=options.bible.read.bind(options.bible),current=options.bible.isCurrent.bind(options.bible),readOutline=options.outlines.read.bind(options.outlines),getBrief=options.outlines.getBrief.bind(options.outlines);
  const mutation=writing?{put:writing.intents.put.bind(writing.intents),bible:writing.bible.start.bind(writing.bible),outline:writing.outlines.start.bind(writing.outlines),biblePresetFor:writing.biblePresetFor.bind(writing),outlinePresetFor:writing.outlinePresetFor.bind(writing)}:null;
  let busy=false;
  async function advance(signal?:AbortSignal):Promise<Readonly<AdaptationProductionProgress>>{
    if(busy)conflict('concurrent coordination round');busy=true;
    const live=()=>signal?.throwIfAborted();
    let bible:ReturnType<typeof captureBible>|null=null,outline:OutlineProgress|null=null;
    let sourceCurrent:AdaptationProductionProgress['sourceCurrent']='not_loaded',briefCurrent:AdaptationProductionProgress['briefCurrent']='not_loaded';
    function result(state:AdaptationProductionState,newBibleDigest?:string,newOutlineDigest?:string):Readonly<AdaptationProductionProgress>{
      return Object.freeze({productionId:intent.productionId,intentDigest,observation:'snapshot_at_read',state,...identity,
        bibleRunDigest:newBibleDigest??bible?.run.digest??null,bibleCandidateDigest:bible?.candidate?.digest??null,bibleReviewDigest:bible?.review?.digest??null,
        outlineRunDigest:newOutlineDigest??outline?.run.digest??null,outlineCandidateDigest:outline?.candidate?.digest??null,outlineReviewDigest:outline?.review?.digest??null,
        sourceCurrent,briefCurrent,nativeAdoption:'not_loaded',screenplayProduction:'not_loaded',qualityReview:'not_loaded',complianceReview:'not_loaded'});
    }
    try{
      live();
      // A committed immutable batch must precede any run. Missing schema/connection is never an empty journal.
      const stored=mutation?await mutation.put(intent):await journal(journalKey);live();
      if(!stored)return result('awaiting_freeze');
      if(adaptationProductionDigest(captureAdaptationProductionIntent(stored))!==intentDigest)conflict('immutable saved intent');
      try{const progress=await readBible(bibleKey);live();bible=captureBible(intent,bibleKey,progress);}catch(error){if(!missingBible(error))throw error;}
      live();
      try{outline=captureOutlineProgress(outlineKey,await readOutline(outlineKey));}catch(error){if(!missingOutline(error))throw error;}
      live();
      if(outline){
        // Never recreate an upstream paid run to repair a missing/rejected prerequisite for an existing downstream run.
        if(!bible?.source)conflict('existing outline requires original confirmed Bible');
        bindOutline(intent,outline.run,bible.source);
        if(outline.review)return result(outline.review.status==='reviewed'?'outline_reviewed':'outline_rejected');
        return result(outline.candidate?'awaiting_outline_review':'awaiting_outline');
      }
      if(!bible){
        if(!mutation)return result('awaiting_bible_start');
        const preset=mutation.biblePresetFor(intent.projectId);
        if(!preset)throw new BibleError('INCOMPLETE','adaptation production Bible execution unavailable');
        if(!same(preset.method,intent.bible.method)||!same(executionForChunks(preset.execution,1),intent.bible.execution))conflict('Bible execution deployment changed');
        live();const run=captureRun(intent,bibleKey,await mutation.bible({...bibleKey,...intent.source,...intent.bible}));
        return result('bible_created',run.digest);
      }
      if(!bible.review)return result(bible.candidate?'awaiting_bible_review':'awaiting_bible');
      if(bible.review.status==='rejected')return result('bible_rejected');
      if(!bible.source)conflict('confirmed Bible source');
      // Currentness is required only for new downstream work. Existing original runs remain recoverable after heads move.
      const isCurrent=await current(bibleKey);live();
      if(isCurrent!==true&&isCurrent!==false)throw new ProjectApplicationError('STORAGE_FAILED','adaptation production source currentness');
      sourceCurrent=isCurrent?'current':'changed';if(!isCurrent)return result('source_changed');
      const savedBrief=await getBrief({...scope,briefId:intent.outline.briefId});live();const brief=validateOutlineBrief(savedBrief.brief);
      if(brief.tenantId!==scope.tenantId||brief.projectId!==scope.projectId||brief.briefId!==intent.outline.briefId)conflict('outline brief scope');
      briefCurrent=brief.revision===intent.outline.expectedRevision&&brief.digest===intent.outline.expectedBriefDigest?'current':'changed';
      if(briefCurrent==='changed')return result('brief_changed');
      if(!mutation)return result('awaiting_outline_start');
      const preset=mutation.outlinePresetFor(intent.projectId);
      if(!preset)throw new OutlineError('INCOMPLETE','adaptation production outline execution unavailable','execution');
      if(!same(outlineExecution(preset.execution),intent.outline.execution))conflict('outline execution deployment changed');
      live();const run=validateOutlineRun(outlineKey,await mutation.outline({...outlineKey,briefId:intent.outline.briefId,expectedRevision:intent.outline.expectedRevision,expectedBriefDigest:intent.outline.expectedBriefDigest,source:bible.source.descriptor,execution:intent.outline.execution}));
      bindOutline(intent,run,bible.source);
      return result('outline_created',undefined,run.digest);
    }finally{busy=false;}
  }
  return advance;
}

/** Internal proposal coordinator. Existing Bible/outline workers exclusively own dispatch and paid-result recovery. */
export function createAdaptationProduction(options:AdaptationProductionOptions){return Object.freeze({advance:projection(options,options)});}
/** Observe an actually saved batch without freezing, starting, enqueueing, materializing or approving anything. */
export function observeAdaptationProduction(options:AdaptationProductionReadOptions,signal?:AbortSignal){return projection(options)(signal);}
