import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {Asset,StableId} from '@camery/ir';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {WorkbenchGenerationLinkSchema,WORKBENCH_GENERATION_LINK_BYTES,type WorkbenchGenerationLink} from '@camery/ir/workbench-generation-link';
import {ShotFramePromptBodySchema} from '@camery/ir/shot-frame-prompt';
import type {LocalCastingReferenceFiles} from '../anchors/casting-reference-files.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {generationCapture,generationDigest,generationTransaction,GenerationError} from './generation-data.js';

const Reference=ShotFramePromptBodySchema.shape.references.element;
const Historical=z.strictObject({collection:z.literal('assets'),object_id:StableId,version:z.int().positive().max(Number.MAX_SAFE_INTEGER),snapshot_revision:z.int().positive().max(Number.MAX_SAFE_INTEGER),value:Asset,parent_version:z.int().positive().nullable(),change_set_id:StableId.nullable()});
/** Actual original native snapshot/history first, then the installed bounded pinned-file reader. Paths never come from the stage command. */
export class PostgresGenerationInputSource{
  private readonly readFile:LocalCastingReferenceFiles['readPinned'];
  constructor(private readonly pool:Pool,files:Pick<LocalCastingReferenceFiles,'readPinned'>){this.readFile=files.readPinned.bind(files);}
  async read(sourceInput:WorkbenchGenerationLink,referenceInput:z.infer<typeof Reference>,signal:AbortSignal){
    const source=generationCapture(WorkbenchGenerationLinkSchema,sourceInput,WORKBENCH_GENERATION_LINK_BYTES),reference=generationCapture(Reference,referenceInput,8192);signal.throwIfAborted();
    const asset=await generationTransaction(this.pool,'camery_integrations:input-source:'+source.command.linkId,client=>this.asset(client,source,reference,signal));
    const bytes=await this.readFile({tenantId:source.ownerScope.tenantId,projectKey:source.ownerScope.projectId,nativeTenantId:source.target.tenantId,nativeProjectId:source.target.projectId},asset,signal);signal.throwIfAborted();return {bytes,mime:asset.file.mime_type};
  }
  async asset(client:Pick<PoolClient,'query'>,sourceInput:WorkbenchGenerationLink,referenceInput:z.infer<typeof Reference>,signal:AbortSignal){
    const source=generationCapture(WorkbenchGenerationLinkSchema,sourceInput,WORKBENCH_GENERATION_LINK_BYTES),reference=generationCapture(Reference,referenceInput,8192),original=source.compiled.source;signal.throwIfAborted();
    if(!source.compiled.references.some(value=>generationDigest(value,8192)===generationDigest(reference,8192)))throw new GenerationError('CONFLICT','original compiled image input membership');
      const rows=await client.query<{package:unknown}>('SELECT package FROM camery_versioning.snapshots WHERE tenant_id=$1 AND project_id=$2 AND revision=$3',[source.target.tenantId,source.target.projectId,original.snapshotRevision]);signal.throwIfAborted();
      if(rows.rows.length!==1||projectCommandDigest(rows.rows[0]!.package,67108864,'original input snapshot')!==original.packageDigest)throw new GenerationError('STORAGE_FAILED','complete original input snapshot digest');
      const snapshot=captureProjectCommand(StoryboardPackageV09,rows.rows[0]!.package,'complete original input snapshot',67108864);if(snapshot.project.id!==source.target.projectId||snapshot.package_id!==original.packageId||snapshot.revision.number!==original.snapshotRevision||snapshot.revision.status!=='adopted')throw new GenerationError('STORAGE_FAILED','original input native snapshot binding');
      const pin=reference.asset;let asset=snapshot.assets.find(value=>value.id===pin.assetId&&value.version===pin.assetVersion);
      if(!asset){const old=await client.query<{snapshot_revision:string;record:unknown}>('SELECT snapshot_revision::text,record FROM camery_versioning.object_revisions WHERE tenant_id=$1 AND project_id=$2 AND object_id=$3 AND version=$4',[source.target.tenantId,source.target.projectId,pin.assetId,pin.assetVersion]);signal.throwIfAborted();if(old.rows.length!==1)throw new GenerationError('NOT_FOUND','exact retained input asset');const row=old.rows[0]!,record=generationCapture(Historical,row.record,65536);if(record.object_id!==pin.assetId||record.version!==pin.assetVersion||String(record.snapshot_revision)!==row.snapshot_revision||record.snapshot_revision>original.snapshotRevision)throw new GenerationError('STORAGE_FAILED','retained input asset history binding');asset=record.value;}
      if(asset.id!==pin.assetId||asset.version!==pin.assetVersion||asset.media_type!=='image'||asset.status!=='ready'||asset.file.sha256!==pin.sha256||!['image/png','image/jpeg','image/webp'].includes(asset.file.mime_type))throw new GenerationError('CONFLICT','exact ready raster input declaration');return asset;
  }
}
