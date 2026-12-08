import type {Pool} from 'pg';
import type {ProjectApplicationOptions} from '../projects/options.js';
import type {GenerationExecutionFrame} from './generation-workflow.js';
import {draftDigest} from '../workbench/draft-data.js';
import {projectCommandDigest} from '../projects/project-command-data.js';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationTransaction,GenerationError} from './generation-data.js';

/** No synthetic session/role. This internal worker reads only the original committed owner/target and current actual source. */
export class PostgresGenerationExecutionSource{
  constructor(private readonly pool:Pool,private readonly projects:Pick<ProjectApplicationOptions,'identities'|'versions'|'workbenchDrafts'|'modeCapabilities'>){}
  async assertCurrent(frame:GenerationExecutionFrame,signal:AbortSignal){
    const {prepared}=frame,source=prepared.input.source,scope=prepared.scope,mapping=await this.projects.identities.resolveProject({tenantId:scope.tenantId,projectId:scope.projectId});signal.throwIfAborted();if(!jsonEqual(mapping.versionKey,source.target))throw new GenerationError('CONFLICT','original generation business/native mapping changed');
    return generationTransaction(this.pool,'camery_integrations:source:'+draftDigest(scope),async client=>{
      const drafts=this.projects.workbenchDrafts,read=this.projects.versions.readForUpdateInTransaction,mode=this.projects.modeCapabilities;if(!drafts?.readInTransaction||!read||!mode)throw new GenerationError('CONFLICT','actual generation source readers unavailable');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[draftDigest(scope)]);await client.query('SELECT draft_id FROM camery_workbench.drafts WHERE tenant_id=$1 AND project_id=$2 AND author_id=$3 AND draft_id=$4 FOR UPDATE',[scope.tenantId,scope.projectId,scope.authorId,prepared.command.draftId]);
      const draft=await drafts.readInTransaction(client,{ownerScope:scope,target:source.target},prepared.command.draftId);if(!draft||draft.kind!=='generation'||draft.archivedAt!==null||draft.draftRevision!==prepared.command.draftRevision||draft.bodyDigest!==source.command.bodyDigest)throw new GenerationError('CONFLICT','original frame draft changed before sending');
      const current=await read.call(this.projects.versions,client,source.target),original=source.compiled.source,q=source.command.query;
      if(!current||current.writeVersion!==original.writeVersion||current.state.head.revision.number!==original.snapshotRevision||current.state.head.package_id!==original.packageId||current.state.head.project.id!==original.projectId||projectCommandDigest(current.state.head,67108864,'current generation native package')!==original.packageDigest)throw new GenerationError('CONFLICT','complete original native generation source changed');
      if(mode.resolve({tenantId:scope.tenantId,projectKey:scope.projectId,subjectId:scope.authorId},q.mode).deploymentDigest!==q.expectedModeCatalogDigest)throw new GenerationError('CONFLICT','original generation mode deployment changed');signal.throwIfAborted();
    });
  }
}
