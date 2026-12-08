import {captureQuality,freezeQuality} from './input.js';
export {captureQuality,freezeQuality} from './input.js';
import {createIssue} from '@camery/agents';
import {digest} from '@camery/methods';
import {QualityScopeSchema,QualityFindingDetailSchema,QualityFindingSchema,QualityError} from './contracts.js';
import type {QualityFinding} from './contracts.js';
/** The trusted source digest distinguishes immutable Issues from different revisions; pure JSON still grants no source authority. */
export function createQualityFinding(scopeInput:unknown,detailInput:unknown):QualityFinding{
  const scope=captureQuality(QualityScopeSchema,scopeInput,'issue scope',2048),detail=captureQuality(QualityFindingDetailSchema,detailInput,'quality finding',131072),{code,origin,phase,waivable,evidence,...body}=detail;
  for(const entry of evidence){if(!entry.path.startsWith('/')||/~(?![01])/u.test(entry.path)||(entry.quote===null?(entry.start!==null||entry.end!==null):(entry.start===null||entry.end===null||entry.end<=entry.start||entry.end-entry.start!==entry.quote.length)))throw new QualityError('INVALID_REFERENCE','quality finding evidence','evidence');}
  const id='quality-'+digest({scope,detail}),issue=createIssue({issueId:id,taskId:scope.taskId,scope:{tenantId:scope.tenantId,projectId:scope.projectId},objectId:scope.objectId,...body,evidenceScope:'text'});
  return freezeQuality(captureQuality(QualityFindingSchema,{id,sourceDigest:scope.sourceDigest,code,origin,phase,waivable,issue,evidence},'quality finding result',131072));
}
