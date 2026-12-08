import {authorize,parseIdentity} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {APPEARANCE_TIMELINE_COMMAND_BYTES,APPEARANCE_TIMELINE_PAGE_BYTES,AppearanceTimelineQuerySchema,AppearanceTimelinePageSchema} from '@camery/ir/appearance-timeline';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {projectAppearanceTimeline} from './appearance-timeline-project.js';

/** Uses the existing native snapshot reader; no new persistence, model ports or installation probes. */
export class AppearanceTimelineApplication{
  constructor(private readonly options:Pick<ProjectApplicationOptions,'tenantId'|'identities'|'reads'>){}
  async read(input:{subject:unknown;projectId:string;command:unknown}){
    const query=captureProjectCommand(AppearanceTimelineQuerySchema,input.command,'appearance timeline query',APPEARANCE_TIMELINE_COMMAND_BYTES),projectId=captureProjectCommand(IntakeIdSchema,input.projectId,'appearance timeline project',1024),subject=parseIdentity(input.subject);authorize(subject,this.options.tenantId,projectId,'project:read');
    const mapped=await this.options.identities.resolveProject({tenantId:this.options.tenantId,projectId});if(mapped.tenantId!==this.options.tenantId||mapped.projectId!==projectId)throw new ProjectApplicationError('STORAGE_FAILED','appearance timeline project mapping');
    const stored=await this.options.reads.head(mapped.versionKey);if(!stored)throw new ProjectApplicationError('NOT_FOUND','appearance timeline native project');const {head,writeVersion}=stored;
    if(head.project.id!==mapped.versionKey.projectId||head.revision.status!=='adopted')throw new ProjectApplicationError('STORAGE_FAILED','appearance timeline native adopted source');
    if(head.revision.number!==query.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','appearance timeline source');if(writeVersion!==query.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','appearance timeline source');
    const source={contractVersion:1 as const,tenantId:subject.tenantId,subjectId:subject.userId,projectKey:projectId,projectId:head.project.id,packageId:head.package_id,schemaVersion:head.schema_version,snapshotRevision:head.revision.number,writeVersion,source:'native_adopted_snapshot' as const,readOnly:true as const,recognitionState:'not_requested' as const,mediaState:'not_generated' as const,adoptionProof:'not_loaded' as const};
    const {cursor,limit,...selection}=query,binding={kind:'appearance-timeline',source,sessionId:subject.sessionId,selection},position=cursor?decodeReadCursor(binding,cursor,z.strictObject({offset:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER)})):undefined,frame=projectAppearanceTimeline(head,query),rows=frame.items,start=position?.offset??0;
    if(start>rows.length||start===rows.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','appearance timeline cursor position');
    let end=Math.min(rows.length,start+(limit??20));const {items:_,...metadata}=frame;
    for(;;){
      const value={...source,...metadata,items:rows.slice(start,end),total:rows.length,nextCursor:end<rows.length?encodeReadCursor(binding,{offset:end}):null};
      try{return captureProjectCommand(AppearanceTimelinePageSchema,value,'appearance timeline complete page',APPEARANCE_TIMELINE_PAGE_BYTES-512);}
      catch(problem){if(problem instanceof ProjectApplicationError&&problem.code==='INPUT_LIMIT'&&end-start>1){end--;continue;}if(problem instanceof ProjectApplicationError&&problem.code==='INVALID_INPUT')throw new ProjectApplicationError('STORAGE_FAILED','appearance timeline native response shape');throw problem;}
    }
  }
}
