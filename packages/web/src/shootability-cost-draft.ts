import {z} from 'zod';
import {ShootabilityReportSchema,ShootabilityScopeSchema,SHOOTABILITY_RULE_VERSION,type ShootabilityReport,type ShootabilityCostKind} from '@camery/ir/shootability';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

export const SHOOTABILITY_COST_DRAFT_BYTES=32768;
export const shootabilityCostKinds:readonly ShootabilityCostKind[]=['scene','character','location','appearance','risk'];
export const shootabilityCostNames:Record<ShootabilityCostKind,string>={scene:'场次',character:'角色',location:'地点',appearance:'造型',risk:'含复杂度线索的场景'};
const text=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const rate=z.strictObject({included:z.boolean(),low:text(20),high:text(20)});
/** Raw form strings intentionally retain incomplete and excluded prices; exporting is not an estimate. */
export const ShootabilityCostDraftSchema=z.strictObject({currency:z.enum(['CNY','USD']),note:text(2000),plannedSceneCount:text(6),plannedRiskSceneCount:text(6),rates:z.strictObject({scene:rate,character:rate,location:rate,appearance:rate,risk:rate})});
export type ShootabilityCostDraft=z.infer<typeof ShootabilityCostDraftSchema>;
export interface ShootabilityCostDraftOwner{tenantId:string;projectKey:string;subjectId:string}
const FileSchema=z.strictObject({schema:z.literal('camery.shootability-cost-draft/local-v1'),owner:z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema}),source:ShootabilityReportSchema.shape.source,scope:ShootabilityScopeSchema,ruleVersion:z.literal(SHOOTABILITY_RULE_VERSION),savedAt:z.iso.datetime({precision:3}),draft:ShootabilityCostDraftSchema,sourceStatus:z.literal('local_draft_only')}).refine(value=>value.owner.projectKey===value.source.projectKey);
export type ShootabilityCostDraftFile=z.infer<typeof FileSchema>;
export function captureShootabilityCostDraftFile(input:unknown):ShootabilityCostDraftFile{
  try{const result=FileSchema.parse(snapshotJson(input,SHOOTABILITY_COST_DRAFT_BYTES));freezeScreenplayPreparation(result);return result;}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('INVALID_REQUEST');}
}
export function readShootabilityCostDraftFile(bytes:Uint8Array):ShootabilityCostDraftFile{
  if(bytes.byteLength>SHOOTABILITY_COST_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');
  let input:unknown;try{const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);input=JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text);}catch{throw new ApiError('INVALID_REQUEST');}return captureShootabilityCostDraftFile(input);
}
export type ShootabilityCostDraftMatch='same_version'|'source_changed'|'different_owner'|'different_project'|'different_scope'|'different_schema';
export function shootabilityCostDraftMatch(file:ShootabilityCostDraftFile,owner:ShootabilityCostDraftOwner,report:ShootabilityReport):ShootabilityCostDraftMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  if(file.owner.projectKey!==owner.projectKey||report.source.projectKey!==owner.projectKey||file.source.projectId!==report.source.projectId||file.source.packageId!==report.source.packageId)return 'different_project';
  if(file.scope.kind!==report.scope.kind||file.scope.kind==='episode'&&(report.scope.kind!=='episode'||file.scope.episodeId!==report.scope.episodeId))return 'different_scope';
  if(file.source.schemaVersion!==report.source.schemaVersion||file.ruleVersion!==report.ruleVersion)return 'different_schema';
  return file.source.snapshotRevision===report.source.snapshotRevision&&file.source.writeVersion===report.source.writeVersion?'same_version':'source_changed';
}
export function exportShootabilityCostDraft(owner:ShootabilityCostDraftOwner,report:ShootabilityReport,draft:ShootabilityCostDraft):void{
  const value=captureShootabilityCostDraftFile({schema:'camery.shootability-cost-draft/local-v1',owner,source:report.source,scope:report.scope,ruleVersion:report.ruleVersion,savedAt:new Date().toISOString(),draft,sourceStatus:'local_draft_only'}),text=JSON.stringify(value,null,2);
  if(new TextEncoder().encode(text).byteLength>SHOOTABILITY_COST_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='shootability-cost-draft.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
