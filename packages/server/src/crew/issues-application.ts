import {z} from 'zod';
import {authorize,parseIdentity} from '@camery/access';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {CREW_ISSUE_RECORD_BYTES,CrewIssuesQuerySchema,CrewIssuesHeaderSchema,CrewIssuesPageQuerySchema,CrewIssuesPageSchema,CrewIssuesValueQuerySchema,CrewIssuesValuePageSchema} from '@camery/ir/crew-issues';
import type {CrewIssuesQuery} from '@camery/ir/crew-issues';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {fitSharedRows} from '../projects/shared-candidate-values.js';
import {editorialBytes} from '../editorial/records.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import type {PostgresCrewIssueReadStore,CrewIssueReadSelection} from './issues-store.js';

interface Context{subject:unknown;projectId:string}
export type CrewIssueReadPort=Pick<PostgresCrewIssueReadStore,'read'>;
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'crew issue request',32768);
const position=z.strictObject({issueId:z.string().min(1).max(200)});
const valuePosition=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
function bytes(input:unknown){const value=editorialBytes(input);if(value.bytes.length>CREW_ISSUE_RECORD_BYTES)throw new ProjectApplicationError('INPUT_LIMIT','complete crew issue');return value;}
function excerpt(text:string){let end=Math.min(512,text.length);if(end<text.length&&end>0&&text.charCodeAt(end-1)>=0xD800&&text.charCodeAt(end-1)<=0xDBFF&&text.charCodeAt(end)>=0xDC00&&text.charCodeAt(end)<=0xDFFF)end--;return {problemExcerpt:text.slice(0,end),problemTruncated:end<text.length};}
export class CrewIssuesApplication{
  constructor(private readonly tenantId:string,private readonly store?:CrewIssueReadPort){}
  private scope(input:Context){const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');return {key:{tenantId:this.tenantId,projectId},subject};}
  capabilities(input:Context){const scope=this.scope(input);return {contractVersion:1 as const,projectKey:scope.key.projectId,enabled:!!this.store,readOnly:true as const};}
  private async load(scope:ReturnType<CrewIssuesApplication['scope']>,query:CrewIssuesQuery,selection?:CrewIssueReadSelection){
    if(!this.store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','crew issue reader unavailable');
    const result=await this.store.read(scope.key,{taskId:query.taskId,expectedTreeId:query.expectedTreeId},selection),task=result.catalog.task;
    if(task.tenantId!==scope.key.tenantId||task.projectId!==scope.key.projectId||task.taskId!==query.taskId)throw new ProjectApplicationError('STORAGE_FAILED','crew issue task scope');
    if(task.treeId!==query.expectedTreeId)throw new ProjectApplicationError('CONFLICT','crew issue task tree changed');
    // Execution status can advance without changing these immutable issues; it is captured metadata, not the catalog version.
    const {status:_status,...identity}=task,catalogDigest=projectCommandDigest({...result.catalog,task:identity},CREW_ISSUE_RECORD_BYTES,'crew issue catalog');
    return {result,body:{contractVersion:1 as const,tenantId:scope.key.tenantId,projectKey:scope.key.projectId,subjectId:scope.subject.userId,taskId:task.taskId,treeId:task.treeId,catalogDigest}};
  }
  async header(input:Context&{command:unknown}){
    const scope=this.scope(input),query=capture(CrewIssuesQuerySchema,input.command),loaded=await this.load(scope,query),catalog=loaded.result.catalog,task=catalog.task;
    return captureProjectCommand(CrewIssuesHeaderSchema,{...loaded.body,task:{agent:task.agent,status:task.status,durableTaskId:task.durableTaskId,objectCount:task.objectIds.length},issueCount:catalog.issueCount,lastEventId:catalog.lastEventId,eventCount:catalog.eventCount,sourceStatus:'stored_task_issues',resolutionStatus:'not_loaded'},'crew issue header',983040);
  }
  async page(input:Context&{command:unknown}){
    const scope=this.scope(input),query=capture(CrewIssuesPageQuerySchema,input.command),binding={kind:'crew-task-issue-page',...scope.key,subjectId:scope.subject.userId,sessionId:scope.subject.sessionId,taskId:query.taskId,treeId:query.expectedTreeId,catalogDigest:query.expectedCatalogDigest,severity:query.severity??null,evidenceScope:query.evidenceScope??null},after=query.cursor?decodeReadCursor(binding,query.cursor,position).issueId:undefined;
    const loaded=await this.load(scope,query,{kind:'page',limit:query.limit??20,...(after!==undefined?{afterIssueId:after}:{}),...(query.severity!==undefined?{severity:query.severity}:{}),...(query.evidenceScope!==undefined?{evidenceScope:query.evidenceScope}:{})});
    if(loaded.body.catalogDigest!==query.expectedCatalogDigest)throw new ProjectApplicationError('CONFLICT','crew issue catalog changed');
    const rows=loaded.result.items.map(item=>{const issue=item.issue,value=bytes(issue);if(value.digest!==item.digest||issue.scope.tenantId!==scope.key.tenantId||issue.scope.projectId!==scope.key.projectId||issue.taskId!==query.taskId||query.severity!==undefined&&issue.severity!==query.severity||query.evidenceScope!==undefined&&issue.evidenceScope!==query.evidenceScope)throw new ProjectApplicationError('STORAGE_FAILED','crew issue row binding');return {issueId:issue.issueId,objectId:issue.objectId,path:issue.path,severity:issue.severity,evidenceScope:issue.evidenceScope,...excerpt(issue.problem),rippleCount:issue.ripple.length,record:{encoding:'base64url-json-utf8' as const,digest:value.digest,byteLength:value.bytes.length}};});
    return fitSharedRows(CrewIssuesPageSchema,rows,items=>{const last=items.at(-1);return {...loaded.body,severity:query.severity??null,evidenceScope:query.evidenceScope??null,total:loaded.result.total,items,nextCursor:(loaded.result.hasMore||items.length<rows.length)&&last?encodeReadCursor(binding,{issueId:last.issueId}):null};});
  }
  async value(input:Context&{command:unknown}){
    const scope=this.scope(input),query=capture(CrewIssuesValueQuerySchema,input.command),loaded=await this.load(scope,query,{kind:'value',issueId:query.issueId});
    if(loaded.body.catalogDigest!==query.expectedCatalogDigest)throw new ProjectApplicationError('CONFLICT','crew issue catalog changed');
    const item=loaded.result.items[0];if(!item)throw new ProjectApplicationError('NOT_FOUND','original crew issue');const issue=item.issue,value=bytes(issue);
    if(issue.issueId!==query.issueId||issue.taskId!==query.taskId||issue.scope.tenantId!==scope.key.tenantId||issue.scope.projectId!==scope.key.projectId||value.digest!==item.digest)throw new ProjectApplicationError('STORAGE_FAILED','crew issue value binding');
    if(value.digest!==query.expectedIssueDigest)throw new ProjectApplicationError('CONFLICT','crew issue digest changed');
    const binding={kind:'crew-task-issue-value',...loaded.body,sessionId:scope.subject.sessionId,issueId:query.issueId,digest:value.digest},offset=query.cursor?decodeReadCursor(binding,query.cursor,valuePosition).offset:0;
    if(offset>=value.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','crew issue value offset');const end=Math.min(offset+(query.limit??65536),value.bytes.length);
    return captureProjectCommand(CrewIssuesValuePageSchema,{...loaded.body,issueId:query.issueId,digest:value.digest,total:value.bytes.length,offset,data:value.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<value.bytes.length?encodeReadCursor(binding,{offset:end}):null},'crew issue value page',983040);
  }
}
