import {createHash} from 'node:crypto';
import {z} from 'zod';
import {canonical,freeze} from '@camery/methods';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WORKBENCH_DRAFT_RECORD_BYTES,WORKBENCH_DRAFT_BUDGET_ISSUE} from '@camery/ir/workbench-draft';

export class WorkbenchDraftError extends Error{
  override readonly name='WorkbenchDraftError';
  constructor(readonly code:'INVALID_INPUT'|'INPUT_LIMIT'|'DRAFT_CONFLICT'|'LAYOUT_CONFLICT'|'IDEMPOTENCY_CONFLICT'|'NOT_FOUND'|'DRAFT_ARCHIVED'|'DRAFT_DELETED'|'DRAFT_HAS_EXECUTION_HISTORY'|'REVISION_LIMIT'|'STORAGE_FAILED',readonly context:string){super(`Workbench draft ${code}: ${context}`);}
}
export const DraftAuthoritySchema=z.strictObject({ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema});
export type DraftAuthority=z.infer<typeof DraftAuthoritySchema>;
export function draftCapture<S extends z.ZodType>(schema:S,input:unknown,bytes=WORKBENCH_DRAFT_RECORD_BYTES):z.infer<S>{
  try{const value=schema.safeParse(snapshotJson(input,bytes,65536));if(value.success)return freeze(value.data) as z.infer<S>;if(value.error.issues.some(issue=>issue.code==='too_big'||issue.message===WORKBENCH_DRAFT_BUDGET_ISSUE))throw new WorkbenchDraftError('INPUT_LIMIT','complete draft schema budget');}catch(problem){if(problem instanceof WorkbenchDraftError)throw problem;if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new WorkbenchDraftError('INPUT_LIMIT','complete draft boundary');}
  throw new WorkbenchDraftError('INVALID_INPUT','draft contract');
}
export function draftDigest(input:unknown,bytes=WORKBENCH_DRAFT_RECORD_BYTES){return createHash('sha256').update(canonical(snapshotJson(input,bytes,65536))).digest('hex');}
export function draftAt(input:unknown):string{const value=z.iso.datetime({precision:3}).safeParse(input);if(!value.success)throw new WorkbenchDraftError('STORAGE_FAILED','draft clock');return value.data;}
