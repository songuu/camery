import {z} from 'zod';
import {authorize,parseIdentity} from '@camery/access';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {CREW_QUESTION_RECORD_BYTES,CrewQuestionRecordQuerySchema,CrewQuestionRecordHeaderSchema,CrewQuestionRecordValueQuerySchema,CrewQuestionRecordValuePageSchema} from '@camery/ir/crew-question';
import type {CrewQuestionRecordQuery} from '@camery/ir/crew-question';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {editorialBytes} from '../editorial/records.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import type {PostgresCrewQuestionRecordStore} from './question-record-store.js';

interface Context{subject:unknown;projectId:string}
export type CrewQuestionRecordPort=Pick<PostgresCrewQuestionRecordStore,'read'>;
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'crew question record request',32768);
function bytes(value:unknown){const data=editorialBytes(value);if(data.bytes.length>CREW_QUESTION_RECORD_BYTES)throw new ProjectApplicationError('INPUT_LIMIT','complete crew question record');return data;}
function reference(data:ReturnType<typeof bytes>){return {encoding:'base64url-json-utf8' as const,digest:data.digest,byteLength:data.bytes.length};}
export class CrewQuestionRecordApplication{
  constructor(private readonly tenantId:string,private readonly records?:CrewQuestionRecordPort){}
  private scope(input:Context){const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');return {key:{tenantId:this.tenantId,projectId},subject};}
  capabilities(input:Context){const scope=this.scope(input);return {contractVersion:1 as const,projectKey:scope.key.projectId,enabled:!!this.records,readOnly:true as const};}
  private async load(input:Context,query:CrewQuestionRecordQuery){
    const scope=this.scope(input);if(!this.records)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','crew question record unavailable');
    const result=await this.records.read(scope.key,query.taskId,query.questionId),question=result.question;
    if(question.scope.tenantId!==scope.key.tenantId||question.scope.projectId!==scope.key.projectId||question.taskId!==query.taskId||question.questionId!==query.questionId)throw new ProjectApplicationError('STORAGE_FAILED','crew question record binding');
    if(question.questionDigest!==query.expectedQuestionDigest)throw new ProjectApplicationError('CONFLICT','original crew question changed');
    const record=bytes(question),body={contractVersion:1 as const,tenantId:scope.key.tenantId,projectKey:scope.key.projectId,subjectId:scope.subject.userId,taskId:question.taskId,questionId:question.questionId,questionDigest:question.questionDigest,recordDigest:record.digest};
    return {scope,result,question,record,body};
  }
  async header(input:Context&{command:unknown}){
    const query=capture(CrewQuestionRecordQuerySchema,input.command),loaded=await this.load(input,query),question=loaded.question;let end=Math.min(2000,question.prompt.length);
    if(end<question.prompt.length&&end>0&&question.prompt.charCodeAt(end-1)>=0xD800&&question.prompt.charCodeAt(end-1)<=0xDBFF&&question.prompt.charCodeAt(end)>=0xDC00&&question.prompt.charCodeAt(end)<=0xDFFF)end--;
    return captureProjectCommand(CrewQuestionRecordHeaderSchema,{...loaded.body,sourceStatus:'stored_question',status:question.status,capturedDelivery:loaded.result.delivery,task:loaded.result.task,promptExcerpt:question.prompt.slice(0,end),promptTruncated:end<question.prompt.length,choiceCount:question.choices.length,objectCount:question.objectIds.length,record:reference(loaded.record),answer:question.answer?{actorId:question.answer.actorId,record:reference(bytes(question.answer))}:null},'crew question record header',983040);
  }
  async value(input:Context&{command:unknown}){
    const query=capture(CrewQuestionRecordValueQuerySchema,input.command),loaded=await this.load(input,query);
    if(loaded.record.digest!==query.expectedRecordDigest)throw new ProjectApplicationError('CONFLICT','crew question answer changed');
    const value=query.section==='record'?loaded.question:loaded.question.answer;if(!value)throw new ProjectApplicationError('NOT_FOUND','crew question has no stored answer');const data=query.section==='record'?loaded.record:bytes(value);
    if(data.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','crew question value changed');
    const binding={kind:'crew-question-record-value',...loaded.body,sessionId:loaded.scope.subject.sessionId,section:query.section,digest:data.digest},offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(offset>=data.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','crew question value offset');const end=Math.min(offset+(query.limit??65536),data.bytes.length);
    return captureProjectCommand(CrewQuestionRecordValuePageSchema,{...loaded.body,section:query.section,digest:data.digest,total:data.bytes.length,offset,data:data.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<data.bytes.length?encodeReadCursor(binding,{offset:end}):null},'crew question value page',983040);
  }
}
