import type {AnchorCastingPreparation} from '@camery/ir/anchor-casting';
import {ANCHOR_CASTING_PLAN_BYTES} from '@camery/ir/anchor-casting';
import {projectCommandDigest} from '../projects/project-command-data.js';

type Scope=Pick<AnchorCastingPreparation,'tenantId'|'projectKey'|'subjectId'|'authorId'>;
type Candidate=Omit<AnchorCastingPreparation['candidates'][number],'requestDigest'>;
/** Shared by first preparation and stored replay; no current registry or current source participates in replay. */
export function castingCandidateRequestDigest(input:{scope:Scope;source:AnchorCastingPreparation['source'];commandDigest:string;candidate:Candidate;mode:AnchorCastingPreparation['profile']['mode'];connectionId:string;compiledWorkflowDigest:string;references:AnchorCastingPreparation['references']}):string{
  const {scope,source,commandDigest,candidate,mode,connectionId,compiledWorkflowDigest,references}=input;
  return projectCommandDigest({scope,source,commandDigest,...candidate,mode,connectionId,compiledWorkflowDigest,references},ANCHOR_CASTING_PLAN_BYTES,'anchor casting request identity');
}
