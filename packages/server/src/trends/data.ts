import {createHash} from 'node:crypto';
import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendDigestConfigSchema} from '@camery/ir/trends';
import {TrendsError} from './contracts.js';

export function trendSnapshot<T>(input:T):T{
  try{return snapshotJson(input,67_108_864,100_000);}catch(error){throw new TrendsError(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'SOURCE_LIMIT':'INVALID_INPUT','data boundary');}
}
export function trendDigest(input:unknown):string{
  const value=trendSnapshot(input),canonical=JSON.stringify(value,(_key:string,entry:unknown)=>entry!==null&&typeof entry==='object'&&!Array.isArray(entry)?Object.fromEntries(Object.entries(entry).sort(([a],[b])=>a<b?-1:a>b?1:0)):entry);
  return createHash('sha256').update(canonical).digest('hex');
}
export function trendTenant(input:string):string{const parsed=IntakeIdSchema.safeParse(input);if(!parsed.success)throw new TrendsError('INVALID_INPUT','tenant');return parsed.data;}
export function trendConfig(input:unknown){
  let captured:unknown;try{captured=snapshotJson(input,262_144,16384);}catch{throw new TrendsError('INVALID_INPUT','digest configuration capacity');}
  const parsed=TrendDigestConfigSchema.safeParse(captured);if(!parsed.success)throw new TrendsError('INVALID_INPUT','digest configuration');return parsed.data;
}
export function trendInstant(input:string):string{
  if(!z.iso.datetime({offset:true}).max(64).safeParse(input).success||!Number.isFinite(Date.parse(input)))throw new TrendsError('INVALID_INPUT','timestamp');
  return new Date(input).toISOString();
}
export function digestIdentity(tenantId:string,date:string,configVersion:string){return `digest_${trendDigest({tenantId,date,configVersion})}`;}
