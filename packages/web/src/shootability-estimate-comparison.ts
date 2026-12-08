import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ShootabilityReportSchema,type ShootabilityReport,type ShootabilityCostKind} from '@camery/ir/shootability';
import {shootabilityCostKinds} from './shootability-cost-draft.js';

type Range=NonNullable<ShootabilityReport['budget']['total']>;
export type ShootabilityEndpointChange={lowEndpoint:string;highEndpoint:string};
export type ShootabilityLineChange={kind:ShootabilityCostKind;delta:ShootabilityEndpointChange|null;reason:'known'|'excluded'|'unknown'};
export type ShootabilityEstimateComparison=
  |{status:'not_comparable';reason:'source'|'scope'|'currency'}
  |{status:'compared';total:ShootabilityEndpointChange|null;totalReason:'known'|'unknown'|'included_scope_changed';lines:ShootabilityLineChange[]};
export class ShootabilityComparisonError extends Error{
  override readonly name='ShootabilityComparisonError';
  constructor(readonly code:'INPUT_LIMIT'|'INVALID_RECORD'){super(`Shootability estimate comparison failed (${code})`);}
}
const ordered=(range:Range|null)=>range===null||range.lowMinor<=range.highMinor;
/** Capture only an actual report, retaining its own source and assumptions rather than current form values. */
export function captureShootabilityEstimate(input:ShootabilityReport):ShootabilityReport{
  let report:ShootabilityReport;
  try{report=ShootabilityReportSchema.parse(snapshotJson(input,65536));}
  catch(problem){throw new ShootabilityComparisonError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_RECORD');}
  const {budget}=report,missing=budget.lines.filter(line=>line.included&&line.subtotal===null).map(line=>line.kind),total=budget.total;
  if(budget.currency!==report.assumptions.currency||new Set(budget.lines.map(line=>line.kind)).size!==shootabilityCostKinds.length||budget.missing.length!==missing.length||new Set(budget.missing).size!==missing.length||missing.some(kind=>!budget.missing.includes(kind))
    ||!ordered(total)||budget.lines.some(line=>!ordered(line.unit)||!ordered(line.subtotal))||(budget.status==='estimated')!==(total!==null)
    ||(total!==null)!==(missing.length===0&&budget.lines.some(line=>line.included)))throw new ShootabilityComparisonError('INVALID_RECORD');
  if(total!==null){
    const included=budget.lines.filter(line=>line.included);
    if(included.some(line=>line.subtotal===null)||(['lowMinor','highMinor'] as const).some(key=>included.reduce((sum,line)=>sum+BigInt(line.subtotal![key]),0n)!==BigInt(total[key])))throw new ShootabilityComparisonError('INVALID_RECORD');
  }
  return report;
}
/** Endpoint-to-endpoint changes, not an uncertainty interval for the subtraction of two ranges. */
function endpoints(before:Range,after:Range):ShootabilityEndpointChange{return {lowEndpoint:(BigInt(after.lowMinor)-BigInt(before.lowMinor)).toString(),highEndpoint:(BigInt(after.highMinor)-BigInt(before.highMinor)).toString()};}
export function compareShootabilityEstimates(before:ShootabilityReport,after:ShootabilityReport):ShootabilityEstimateComparison{
  const left=captureShootabilityEstimate(before),right=captureShootabilityEstimate(after);
  if((Object.keys(left.source) as Array<keyof typeof left.source>).some(key=>left.source[key]!==right.source[key])||left.ruleVersion!==right.ruleVersion)return {status:'not_comparable',reason:'source'};
  if(left.scope.kind!==right.scope.kind||left.scope.kind==='episode'&&(right.scope.kind!=='episode'||left.scope.episodeId!==right.scope.episodeId))return {status:'not_comparable',reason:'scope'};
  if(left.budget.currency!==right.budget.currency)return {status:'not_comparable',reason:'currency'};
  let includedScopeChanged=false;
  const lines=shootabilityCostKinds.map(kind=>{
    const a=left.budget.lines.find(line=>line.kind===kind)!,b=right.budget.lines.find(line=>line.kind===kind)!;
    if(a.included!==b.included)includedScopeChanged=true;
    if(!a.included||!b.included)return {kind,delta:null,reason:'excluded' as const};
    return a.subtotal===null||b.subtotal===null?{kind,delta:null,reason:'unknown' as const}:{kind,delta:endpoints(a.subtotal,b.subtotal),reason:'known' as const};
  });
  const total=includedScopeChanged||left.budget.total===null||right.budget.total===null?null:endpoints(left.budget.total,right.budget.total);
  return {status:'compared',total,totalReason:includedScopeChanged?'included_scope_changed':total===null?'unknown':'known',lines};
}
export function shootabilityMinorText(value:number|string,showPositive=false):string{
  const minor=BigInt(value),magnitude=minor<0n?-minor:minor,whole=(magnitude/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,',');
  return `${minor<0n?'-':showPositive&&minor>0n?'+':''}${whole}.${(magnitude%100n).toString().padStart(2,'0')}`;
}
