import {AccessError} from '@camery/access';
import {ProductionLineageSchema} from '@camery/ir/production-lineage';
import type {UpstreamProductionQuery} from '@camery/ir/production-lineage';
import type {ScreenplaySourceView} from '@camery/script/screenplay/node';
import {observeAdaptationProduction} from './adaptation-production.js';
import {adaptationProductionDigest,adaptationProductionIdentity,captureAdaptationProductionIntent} from './adaptation-production-contracts.js';
import type {AdaptationProductionReadOptions} from './adaptation-production-read-options.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand} from './projects/project-command-data.js';

/** Uses only the real saved upstream batch and its original Bible/outline proofs. No start/approve ports. */
export async function readScreenplayProductionLineage(input:{tenantId:string;projectId:string;authorId:string;query:UpstreamProductionQuery;view:ScreenplaySourceView;upstream?:AdaptationProductionReadOptions}){
  const{query,view,upstream}=input,scope={tenantId:input.tenantId,projectId:input.projectId};
  if(!upstream||upstream.tenantId!==scope.tenantId||upstream.projectId!==scope.projectId)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay upstream reader unavailable');
  const stored=await upstream.journal.read({...scope,productionId:query.productionId});
  if(!stored)throw new ProjectApplicationError('NOT_FOUND','screenplay original upstream batch');
  const intent=captureAdaptationProductionIntent(stored);
  if(intent.tenantId!==scope.tenantId||intent.projectId!==scope.projectId||intent.authorId!==input.authorId)throw new AccessError('FORBIDDEN');
  const digest=adaptationProductionDigest(intent),identity=adaptationProductionIdentity(intent);
  if(intent.productionId!==query.productionId||digest!==query.expectedIntentDigest)throw new ProjectApplicationError('CONFLICT','screenplay original upstream intent');
  const progress=await observeAdaptationProduction({intent,intents:{read:upstream.journal.read.bind(upstream.journal)},bible:upstream.bible,outlines:upstream.outlines});
  if(progress.state!=='outline_reviewed'||progress.intentDigest!==digest)throw new ProjectApplicationError('CONFLICT','screenplay original upstream human review');
  const head=view.head;
  if(head.schema_version!=='0.7.0-draft'&&head.schema_version!=='0.8.0-draft'&&head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','screenplay upstream native outline');
  const plans=head.adaptation_plans.filter(row=>row.id===view.context.outline.plan.id&&row.version===view.context.outline.plan.version);
  if(plans.length!==1)throw new ProjectApplicationError('CONFLICT','screenplay upstream exact native plan');
  // describeSource already reconstructed the original reviewed Outline under its real source locks.
  const source=plans[0]!.source;
  if(source.tenant_key!==scope.tenantId||source.project_key!==scope.projectId||source.run_id!==identity.outlineRunId||source.run_digest!==progress.outlineRunDigest||source.candidate_digest!==progress.outlineCandidateDigest||source.review_digest!==progress.outlineReviewDigest
    ||source.brief_id!==intent.outline.briefId||source.brief_revision!==intent.outline.expectedRevision||source.brief_digest!==intent.outline.expectedBriefDigest||source.source_digest!==view.context.outline.sourceDigest)throw new ProjectApplicationError('CONFLICT','screenplay adopted outline belongs to upstream batch');
  return captureProjectCommand(ProductionLineageSchema,{productionId:intent.productionId,intentDigest:digest,outlineRunId:source.run_id,outlineRunDigest:source.run_digest,outlineCandidateDigest:source.candidate_digest,outlineReviewDigest:source.review_digest,sourceDigest:source.source_digest},'screenplay frozen upstream lineage',32768);
}
