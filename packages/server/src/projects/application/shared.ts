import {z} from 'zod';
import {StableId} from '@camery/ir';
import {freeze} from '@camery/methods';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import type {VersionProjectKey} from '@camery/versioning/node';
import type {WorkbenchDraftCandidateSubmit} from '@camery/ir/workbench-draft-candidate';
import type {WorkbenchDraftCandidateSource} from '@camery/ir/workbench-author-types';
import {ProjectApplicationError} from '../intent-contracts.js';

export interface Context {subject:unknown;projectId:string}
export type DraftSubmission={command:WorkbenchDraftCandidateSubmit;origin:WorkbenchDraftCandidateSource};
export const stable=StableId.refine(value=>value.length===26);
export function capture<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{
  try{const parsed=schema.safeParse(snapshotJson(input,540672));if(parsed.success)return freeze(parsed.data) as z.infer<S>;}
  catch(error){if(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT')throw new ProjectApplicationError('INPUT_LIMIT','command boundary');}
  throw new ProjectApplicationError('INVALID_INPUT','command boundary');
}
export const expectation=(value:{expectedSnapshotRevision:number;expectedWriteVersion:number})=>({expectedSnapshotRevision:value.expectedSnapshotRevision,expectedWriteVersion:value.expectedWriteVersion});
export const sameTarget=(left:VersionProjectKey,right:VersionProjectKey)=>left.tenantId===right.tenantId&&left.projectId===right.projectId;
