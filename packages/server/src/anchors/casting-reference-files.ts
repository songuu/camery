import {open,realpath,stat} from 'node:fs/promises';
import type {BigIntStats} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {Asset} from '@camery/ir';
import {AnchorCastingPreparationSchema} from '@camery/ir/anchor-casting';
import {AnchorCastingTaskReferenceSchema,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

const p=AnchorCastingPreparationSchema.shape;
const PinnedScope=z.strictObject({tenantId:p.tenantId,projectKey:p.projectKey,nativeTenantId:p.source.shape.nativeTenantId,nativeProjectId:p.source.shape.projectId});
const Root=z.strictObject({projectKey:p.projectKey,nativeTenantId:p.source.shape.nativeTenantId,nativeProjectId:p.source.shape.projectId,directory:z.string().min(1).max(4096).refine(value=>path.isAbsolute(value)&&!/[\0\r\n]/.test(value))});
export const CastingReferenceFilesSchema=z.strictObject({schema:z.literal('camery.anchor-casting-reference-files/v1'),tenantId:p.tenantId,projects:z.array(Root).max(256).refine(values=>new Set(values.map(value=>value.projectKey)).size===values.length)});
export type CastingReferenceFiles=z.infer<typeof CastingReferenceFilesSchema>;
const MEDIA_BYTES=67_108_864;
function fail(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','casting original reference file '+detail);}
function inside(root:string,filename:string):boolean{const relative=path.relative(root,filename);return relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);}
function identity(a:BigIntStats,b:BigIntStats):boolean{return a.ino>0n&&a.dev>=0n&&a.ino===b.ino&&a.dev===b.dev;}

/** Paths come only from the actual pinned native Asset; callers cannot supply a file path or change the project root. */
export class LocalCastingReferenceFiles{
  private readonly config:Readonly<CastingReferenceFiles>;
  private readonly mediaType:'image'|'audio'|'video';
  constructor(input:CastingReferenceFiles,options:{mediaType?:'image'|'audio'|'video'}={}){this.config=captureProjectCommand(CastingReferenceFilesSchema,input,'casting reference file roots',1_048_576);this.mediaType=captureProjectCommand(z.enum(['image','audio','video']),options.mediaType??'image','casting reference media declaration',1024);}
  async read(referenceInput:AnchorCastingTaskReference,assetInput:z.infer<typeof Asset>,signal:AbortSignal):Promise<Uint8Array>{
    const reference=captureProjectCommand(AnchorCastingTaskReferenceSchema,referenceInput,'casting reference file owner',8192);return this.readPinned({tenantId:reference.tenantId,projectKey:reference.projectKey,nativeTenantId:reference.nativeTenantId,nativeProjectId:reference.nativeProjectId},assetInput,signal);
  }
  /** Shared exact-asset reader; generation callers do not fabricate a casting task reference. */
  async readPinned(scopeInput:z.infer<typeof PinnedScope>,assetInput:z.infer<typeof Asset>,signal:AbortSignal):Promise<Uint8Array>{
    const reference=captureProjectCommand(PinnedScope,scopeInput,'pinned reference file owner',8192),asset=captureProjectCommand(Asset,assetInput,'casting exact native media file',65_536);
    if(reference.tenantId!==this.config.tenantId||asset.status!=='ready'||asset.media_type!==this.mediaType)fail('original owner or ready media declaration');
    const root=this.config.projects.find(value=>value.projectKey===reference.projectKey&&value.nativeTenantId===reference.nativeTenantId&&value.nativeProjectId===reference.nativeProjectId);if(!root)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','casting installed reference asset root');
    const filename=asset.file.path;
    // oxlint-disable-next-line eslint/no-control-regex -- Relative native asset paths cannot contain control characters.
    if(!filename||filename.length>4096||filename.includes('\\')||/[\0-\x1f\x7f:]/.test(filename)||path.isAbsolute(filename)||filename.split('/').some(part=>!part||part==='.'||part==='..'))fail('relative native asset path');
    signal.throwIfAborted();
    try{
      const actualRoot=await realpath(root.directory);if(!(await stat(actualRoot)).isDirectory())fail('installed directory');
      const candidate=path.resolve(actualRoot,filename),actual=await realpath(candidate);if(!inside(actualRoot,actual))fail('asset outside installed root');signal.throwIfAborted();
      const handle=await open(actual,'r');
      try{
        const before=await handle.stat({bigint:true});if(!before.isFile()||before.ino<=0n||before.dev<0n||before.size<1n||before.size>BigInt(MEDIA_BYTES))fail('bounded regular media');
        const afterOpenPath=await realpath(candidate);if(!inside(actualRoot,afterOpenPath)||!identity(before,await stat(afterOpenPath,{bigint:true})))fail('opened path identity');
        const chunks:Buffer[]=[];let size=0;const hash=createHash('sha256');
        for await(const chunk of handle.createReadStream({start:0,end:MEDIA_BYTES,autoClose:false,signal})){signal.throwIfAborted();const bytes=chunk as Buffer;size+=bytes.length;if(size>MEDIA_BYTES)fail('read byte limit');chunks.push(bytes);hash.update(bytes);}
        const after=await handle.stat({bigint:true});signal.throwIfAborted();
        if(!identity(before,after)||before.size!==after.size||before.mtimeNs!==after.mtimeNs||before.ctimeNs!==after.ctimeNs||BigInt(size)!==before.size||hash.digest('hex')!==asset.file.sha256)fail('pinned bytes changed or SHA mismatch');
        return new Uint8Array(Buffer.concat(chunks,size));
      }finally{await handle.close();}
    }catch(error){if(signal.aborted||error instanceof ProjectApplicationError)throw error;fail('read unavailable');}
  }
}
