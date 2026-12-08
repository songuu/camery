import type {Pool} from 'pg';
import {z} from 'zod';
import {StableId,StoryboardPackage,validatePackage} from '@camery/ir';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand} from './project-command-data.js';

const stable=StableId.refine(value=>value.length===26);
const Selector=z.strictObject({target:z.strictObject({tenantId:stable,projectId:stable}),packageId:stable,revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)});
export type CandidateSnapshotSelector=z.infer<typeof Selector>;
/** Trusted host port on an already verified native read capability. Historical packages remain native facts, not reconstructed object history. */
export class PostgresCandidateSnapshots{
  constructor(private readonly pool:Pool){}
  async read(input:unknown):Promise<z.infer<typeof StoryboardPackage>>{
    const selection=captureProjectCommand(Selector,input,'candidate base snapshot selector',4096);
    try{
      const rows=await this.pool.query('SELECT s.package FROM camery_versioning.snapshots s JOIN camery_versioning.projects p ON p.tenant_id=s.tenant_id AND p.project_id=s.project_id WHERE s.tenant_id=$1 AND s.project_id=$2 AND s.revision=$3 AND p.package_id=$4',[selection.target.tenantId,selection.target.projectId,selection.revision,selection.packageId]);
      if(!rows.rows.length)throw new ProjectApplicationError('NOT_FOUND','candidate base snapshot');if(rows.rows.length!==1)throw new Error();
      // Native packages have their own schema/capacity. Public evidence is byte-paged after projection, never truncated here.
      const parsed=StoryboardPackage.safeParse(rows.rows[0].package);
      if(!parsed.success||!validatePackage(parsed.data).valid)throw new Error();const head=parsed.data;
      if(head.project.id!==selection.target.projectId||head.package_id!==selection.packageId||head.revision.number!==selection.revision||head.revision.status!=='adopted')throw new Error();return head;
    }catch(error){let known=false;try{known=error instanceof ProjectApplicationError;}catch{/* Opaque storage errors cannot expose diagnostics. */}if(known)throw error;throw new ProjectApplicationError('STORAGE_FAILED','candidate base snapshot');}
  }
}
