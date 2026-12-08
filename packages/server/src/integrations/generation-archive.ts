import {ComfyUiConnector,type JsonObject} from '@camery/model-modes';
import {GenerationOutputFileSchema,GENERATION_MEDIA_BYTES} from '@camery/ir/generation-media';
import {z} from 'zod';
import type {GenerationConnections} from './generation-connections.js';
import type {PostgresGenerationExecutionStore} from './generation-execution-store.js';
import type {PostgresGenerationMediaStore} from './generation-media-store.js';
import type {GenerationScope} from './generation-store.js';
import {generationCapture,generationDigest,GenerationError} from './generation-data.js';
import {CastingImageProbeSchema} from '../anchors/casting-execution.js';

/** Read-only provider recovery. Frozen files and original IDs survive retries; no submission or repair-generation is exposed. */
export class GenerationArchiver{
  private readonly probe:(bytes:Uint8Array,signal:AbortSignal)=>Promise<z.infer<typeof CastingImageProbeSchema>>;
  constructor(private readonly execution:PostgresGenerationExecutionStore,private readonly media:PostgresGenerationMediaStore,private readonly connections:GenerationConnections,probe:{probe(bytes:Uint8Array,signal:AbortSignal):Promise<z.infer<typeof CastingImageProbeSchema>>}){this.probe=probe.probe.bind(probe);}
  async archive(scope:GenerationScope,id:string,signal:AbortSignal){
    const claim=await this.media.claim(scope,id);if(!claim)return {state:'not_claimed' as const};
    try{
      const frame=await this.execution.load(claim.scope,claim.generationId),context={tenantId:claim.scope.tenantId,connectionId:frame.prepared.input.connection.connectionId,modeDigest:frame.prepared.input.connection.mode.digest,idempotencyKey:frame.operation.providerOperationId,signal};
      let connector:ComfyUiConnector|undefined;const remote=()=>connector??=new ComfyUiConnector(this.connections.archiveTransport(claim.scope,frame.prepared.input.connection),{workflow:frame.prepared.input.workflow as JsonObject,mappings:[]});
      let manifest=await this.media.readManifest(claim.scope,claim.generationId);
      if(!manifest){await this.media.renew(claim);const progress=await this.execution.read(claim.scope,claim.generationId);if(progress.progress?.state!=='remote_succeeded'||!progress.progress.remoteId)throw new GenerationError('CONFLICT','original remote result is not successful');const job=await remote().poll(progress.progress.remoteId,context);if(job.id!==progress.progress.remoteId||job.state!=='remote_succeeded')throw new GenerationError('CONFLICT','original successful remote output unavailable');const raw=job.result&&typeof job.result==='object'&&!Array.isArray(job.result)?job.result['files']:null,files=generationCapture(z.array(GenerationOutputFileSchema).min(1).max(this.connections.outputLimit(claim.scope,frame.prepared.input.connection)),raw,32768);manifest=await this.media.freeze(claim,frame,files);}
      if(manifest.connectionDigest!==generationDigest(frame.prepared.input.connection,196608)||manifest.remoteId===null)throw new GenerationError('CONFLICT','original archive connection identity');
      for(const item of manifest.files){signal.throwIfAborted();const old=await this.media.readCandidate(claim.scope,claim.generationId,item.candidateId,true);if(old)continue;await this.media.renew(claim);const downloaded=await remote().download(item.file,context);if(!(downloaded.bytes instanceof Uint8Array)||downloaded.bytes.byteLength===0||downloaded.bytes.byteLength>GENERATION_MEDIA_BYTES)throw new GenerationError('INPUT_LIMIT','complete original result raster bytes');const bytes=new Uint8Array(downloaded.bytes),image=generationCapture(CastingImageProbeSchema,await this.probe(new Uint8Array(bytes),signal),1024);signal.throwIfAborted();await this.media.save(claim,item.index,bytes,image);}
      await this.media.finish(claim);return {state:'archived' as const,generationId:claim.generationId,manifestDigest:manifest.digest};
    }catch(problem){try{await this.media.fail(claim);}catch{/* Preserve the original manifest/bytes even if recording retry timing fails. */}throw problem;}
  }
}
