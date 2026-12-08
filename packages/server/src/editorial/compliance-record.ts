import {AssessmentSchema,FindingSchema} from '@camery/compliance/contracts';
import type {Assessment,Corpus,Policy} from '@camery/compliance/contracts';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

/** Pair the immutable primary record with its actual configured category, rule and complete source segment. */
export function complianceRecordContext(run:{policy:Policy;source:{corpus:Corpus}},section:'literal_findings'|'findings'|'assessments',input:unknown,assessments:readonly Assessment[]=[]){
  const parsed=section==='assessments'?AssessmentSchema.safeParse(input):FindingSchema.safeParse(input);if(!parsed.success)throw new ProjectApplicationError('STORAGE_FAILED','editorial compliance record shape');
  const record=parsed.data,segments=run.source.corpus.segments.filter(item=>item.id===record.segmentId),categories=run.policy.categories.filter(item=>item.id===record.categoryId);
  if(segments.length!==1||categories.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','editorial compliance record material');
  const rules=section==='literal_findings'&&'ruleId' in record?run.policy.rules.filter(rule=>rule.id===record.ruleId):[];
  if(section==='literal_findings'&&rules.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','editorial compliance literal rule');
  let classification:Assessment|null=null;
  if(section!=='literal_findings'){
    const matches=assessments.filter(item=>item.segmentId===record.segmentId&&item.categoryId===record.categoryId);if(matches.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','editorial compliance classification pair');classification=matches[0]!;
  }
  return {record,classification,segment:segments[0]!,category:categories[0]!,rule:rules[0]??null,policy:{id:run.policy.id,revision:run.policy.revision,label:run.policy.label,authority:run.policy.authority}};
}
