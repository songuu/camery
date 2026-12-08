import {createHash} from 'node:crypto';
import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {AdoptedFrameMediaCommandSchema,AdoptedFrameMediaReceiptSchema,ADOPTED_FRAME_COMMAND_BYTES,ADOPTED_FRAME_RECEIPT_BYTES,ADOPTED_FRAME_MEDIA_BYTES,type AdoptedFrameMediaCommand} from '@camery/ir/adopted-frame-media';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema} from '@camery/ir/workbench-author-types';
import type {z} from 'zod';
import type {LocalCastingReferenceFiles} from '../anchors/casting-reference-files.js';
import {CastingImageProbeSchema} from '../anchors/casting-execution.js';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {resolveAdoptedFrameBinding,AdoptedFrameBindingError} from '@camery/ir/adopted-frame-media';

type Owner=z.infer<typeof WorkbenchDraftOwnerSchema>;
type Target=z.infer<typeof WorkbenchDraftTargetSchema>;
/** Read the actual adopted binding and local raster only. Construction, source projection and file export perform no I/O. */
export class AdoptedFrameMediaReader{
  private readonly readFile:LocalCastingReferenceFiles['readPinned'];
  private readonly probeImage:(bytes:Uint8Array,signal:AbortSignal)=>Promise<z.infer<typeof CastingImageProbeSchema>>;
  constructor(files:Pick<LocalCastingReferenceFiles,'readPinned'>,probe:{probe(bytes:Uint8Array,signal:AbortSignal):Promise<z.infer<typeof CastingImageProbeSchema>>}){this.readFile=files.readPinned.bind(files);this.probeImage=probe.probe.bind(probe);}
  async read(input:{ownerScope:Owner;target:Target;head:unknown;command:AdoptedFrameMediaCommand}){
    const owner=captureProjectCommand(WorkbenchDraftOwnerSchema,input.ownerScope,'adopted frame viewer',4096),target=captureProjectCommand(WorkbenchDraftTargetSchema,input.target,'adopted frame project mapping',1024),command=captureProjectCommand(AdoptedFrameMediaCommandSchema,input.command,'adopted frame exact command',ADOPTED_FRAME_COMMAND_BYTES),head=captureProjectCommand(StoryboardPackageV09,input.head,'adopted frame complete native snapshot',67108864);
    if(head.revision.status!=='adopted'||target.projectId!==command.expectedProjectId||head.project.id!==target.projectId||head.revision.number!==command.expectedSnapshotRevision||projectCommandDigest(head,67108864,'adopted frame native package')!==command.expectedPackageDigest)throw new ProjectApplicationError('CONFLICT','adopted frame original native snapshot');
    let source:ReturnType<typeof resolveAdoptedFrameBinding>;try{source=resolveAdoptedFrameBinding(head,command);}catch(problem){if(problem instanceof AdoptedFrameBindingError)throw new ProjectApplicationError('CONFLICT',problem.context);throw problem;}const asset=source.asset;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);try{
      const bytes=await this.readFile({tenantId:owner.tenantId,projectKey:owner.projectId,nativeTenantId:target.tenantId,nativeProjectId:target.projectId},asset,controller.signal);if(!(bytes instanceof Uint8Array)||bytes.byteLength===0||bytes.byteLength>ADOPTED_FRAME_MEDIA_BYTES||createHash('sha256').update(bytes).digest('hex')!==command.sha256)throw new ProjectApplicationError('STORAGE_FAILED','adopted frame actual complete image bytes');
      const image=captureProjectCommand(CastingImageProbeSchema,await this.probeImage(bytes,controller.signal),'adopted frame actual raster probe',1024);if(image.mime!==command.mime)throw new ProjectApplicationError('CONFLICT','adopted frame raster differs from native MIME');controller.signal.throwIfAborted();
      const body={contractVersion:1,ownerScope:owner,target,command,bytes:bytes.byteLength,image,meaning:'adopted_panel_file_observed'},receipt=captureProjectCommand(AdoptedFrameMediaReceiptSchema,{...body,digest:projectCommandDigest(body,ADOPTED_FRAME_RECEIPT_BYTES)},'adopted frame actual observation',ADOPTED_FRAME_RECEIPT_BYTES);return {receipt,bytes};
    }catch(problem){if(problem instanceof ProjectApplicationError)throw problem;throw new ProjectApplicationError('STORAGE_FAILED','adopted frame local read or raster probe unavailable');}finally{clearTimeout(timer);}
  }
}
