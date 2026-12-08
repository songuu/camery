import {AdaptationPlan,outlineDependencyIssues} from '@camery/ir';
import {OUTLINE_PRODUCTION_BYTES,OutlineProductionSourceSchema} from '@camery/ir/outline-production';
import type {OutlineProductionQuery} from '@camery/ir/outline-production';
import type {OutlineAdoptionApplication} from './outline-adoption-application.js';
import {captureOutlineIntent,outlineIntentDigest} from './outline-intent-data.js';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';

type Bundle=Awaited<ReturnType<OutlineAdoptionApplication['readBundle']>>;
function conflict(detail:string):never{throw new ProjectApplicationError('CONFLICT','outline production '+detail);}
/** Projects actual native adoption/history and a current complete graph. This function has no mutation ports. */
export function projectOutlineProductionHandoff(bundle:Bundle,query:OutlineProductionQuery){
  const{intent,native,stored,scope,subject,target}=bundle,state=stored.state,head=state.head;
  if(intent.source.source.runId!==query.expectedRunId||intent.applicationId!==query.expectedApplicationId)conflict('selected original candidate');
  if(head.revision.number!==query.expectedSnapshotRevision||stored.writeVersion!==query.expectedWriteVersion)conflict('selected native head');
  if(!intent.request||!native||native.status!=='adopted'||outlineIntentDigest(native.request)!==outlineIntentDigest(intent.request))conflict('actual adopted change');
  if(head.project.id!==target.projectId||head.revision.status!=='adopted'||head.schema_version!=='0.7.0-draft'&&head.schema_version!=='0.8.0-draft'&&head.schema_version!=='0.9.0-draft')conflict('native outline schema');
  const adoptions=state.adoptions.filter(row=>row.change_set_id===intent.changeId);
  if(adoptions.length!==1)conflict('actual adoption cardinality');const adoption=adoptions[0]!;
  if(adoption.scope.kind!=='project'||adoption.scope.id!==target.projectId||adoption.to_revision>head.revision.number)conflict('actual adoption target');
  const planId=intent.source.identities.planId;
  const history=state.revisions.filter(row=>row.collection==='adaptation_plans'&&row.object_id===planId&&row.snapshot_revision<=adoption.to_revision);
  const latest=history.reduce((revision,row)=>Math.max(revision,row.snapshot_revision),0),atAdoption=history.filter(row=>row.snapshot_revision===latest);
  if(atAdoption.length!==1||!atAdoption[0]!.value)conflict('adopted plan history');
  const original=captureOutlineIntent(AdaptationPlan,atAdoption[0]!.value,'outline production adopted plan',16777216),plans=head.adaptation_plans.filter(row=>row.id===planId);
  if(plans.length!==1||original.id!==planId||original.version!==atAdoption[0]!.version||outlineIntentDigest(plans[0])!==outlineIntentDigest(original))conflict('exact adopted plan still current');
  const plan=plans[0]!,source=plan.source,pin=intent.source.source;
  if(source.tenant_key!==scope.tenantId||source.project_key!==scope.projectId||source.run_id!==pin.runId||source.run_digest!==pin.runDigest||source.brief_digest!==pin.briefDigest||source.candidate_digest!==pin.candidateDigest||source.review_digest!==pin.reviewDigest||source.source_digest!==pin.sourceDigest||source.reviewer_key!==intent.source.reviewer.key||source.reviewer_id!==intent.source.reviewer.id)conflict('original reviewed source');
  const slots=intent.source.identities.episodes;
  if(slots.length!==plan.brief.episode_count||plan.episodes.length!==slots.length)conflict('complete adopted episode count');
  // Native Episode has an order key; its ordinal is derived exactly as in the continuity/source context.
  const orderedEpisodes=head.episodes.toSorted((a,b)=>a.order_key<b.order_key?-1:a.order_key>b.order_key?1:0);
  if(orderedEpisodes.some((row,index)=>index>0&&row.order_key===orderedEpisodes[index-1]!.order_key))conflict('unambiguous native episode order');
  const owners=new Set([plan.id,...plan.characters.map(row=>row.character.id),...plan.beats.map(row=>row.id),...plan.assets.map(row=>row.id),...plan.plot_units.map(row=>row.id),...plan.decisions.map(row=>row.id)]);
  const plannedEpisodes=plan.episodes.map((ref,index)=>{
    const number=index+1,mappings=slots.filter(row=>row.number===number),rows=head.outline_episode_plans.filter(row=>row.id===ref.id&&row.version===ref.version);
    if(mappings.length!==1||rows.length!==1)conflict('actual episode mapping');const mapping=mappings[0]!,row=rows[0]!;
    if(mapping.planId!==row.id||mapping.episodeId!==row.episode_id||row.number!==number||row.adaptation_plan.id!==plan.id||row.adaptation_plan.version!==plan.version)conflict('owned episode plan');
    const episode=orderedEpisodes[index];if(!episode||episode.id!==row.episode_id)conflict('actual native episode prefix');
    owners.add(row.id);owners.add(episode.id);return {id:episode.id,version:episode.version,number,episodePlan:{id:row.id,version:row.version}};
  });
  if(outlineDependencyIssues(head).some(issue=>owners.has(issue.objectId)))conflict('current outline dependencies');
  const body={contractVersion:1,tenantId:scope.tenantId,projectKey:scope.projectId,subjectId:subject.userId,candidateId:intent.changeId,applicationId:intent.applicationId,nativeProjectId:target.projectId,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:stored.writeVersion,
    run:{id:pin.runId,digest:pin.runDigest,candidateDigest:pin.candidateDigest,reviewDigest:pin.reviewDigest},adoption,outline:{plan:{id:plan.id,version:plan.version},sourceDigest:pin.sourceDigest},plannedEpisodes,observation:'snapshot_at_read',sourceStatus:'adopted_native_outline',readOnly:true};
  return captureProjectCommand(OutlineProductionSourceSchema,{...body,handoffDigest:projectCommandDigest(body,OUTLINE_PRODUCTION_BYTES)},'outline production handoff',OUTLINE_PRODUCTION_BYTES);
}
