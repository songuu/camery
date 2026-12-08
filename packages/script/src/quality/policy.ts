import {ANTIPATTERN_IDS,QUALITY_POLICY_BYTES,QualityPolicySchema,type QualityPolicy} from './policy-contracts.js';
import {QualityError} from './errors.js';
import {captureQuality,freezeQuality} from './input.js';
export * from './policy-contracts.js';
export {QualityError} from './errors.js';
function invalid(path:string):never{throw new QualityError('INVALID_REFERENCE','quality catalog binding',path);}
function unique(values:readonly string[],path:string):void{if(new Set(values).size!==values.length)invalid(path);}
export function validateQualityPolicy(input:unknown):QualityPolicy{
  const policy=captureQuality(QualityPolicySchema,input,'quality policy',QUALITY_POLICY_BYTES);
  unique(policy.cliches.map(row=>row.id),'cliches');unique(policy.antipatterns.map(row=>row.id),'antipatterns');
  if(ANTIPATTERN_IDS.some(id=>!policy.antipatterns.some(row=>row.id===id)))invalid('antipatterns');
  for(const field of ['blacklistedNames','blacklistedSurnames','blacklistedCharacters','surnamePrefixes'] as const)unique(policy.naming[field],'naming.'+field);
  // This literal blacklist uses Unicode code points; offsets in source findings remain UTF-16.
  if(policy.naming.blacklistedCharacters.some(value=>Array.from(value).length!==1))invalid('naming.blacklistedCharacters');
  if(policy.naming.surnamePrefixes.some(value=>value.trim()!==value))invalid('naming.surnamePrefixes');
  return freezeQuality(policy);
}
