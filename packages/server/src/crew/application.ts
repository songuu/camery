import {authorize,parseIdentity,permissionsFor} from '@camery/access';
import {AgentPersistenceError} from '@camery/agents';
import {CrewIdSchema,CrewTaskQuerySchema,CrewQuestionQuerySchema,CrewAnswerCommandSchema} from '@camery/ir/crew';
import {CrewError} from './contracts.js';
import type {CrewOptions,CrewScope} from './contracts.js';

interface Context{subject:unknown;projectId:string}
/** Project work coordination only. Answers use the existing immutable-question/outbox protocol. */
export class CrewApplication{
  constructor(private readonly options:CrewOptions){}
  private scope(input:Context,answer=false):CrewScope{
    const subject=parseIdentity(input.subject),projectId=CrewIdSchema.parse(input.projectId);authorize(subject,this.options.tenantId,projectId,answer?'candidate:write':'project:read');
    return {tenantId:this.options.tenantId,projectId,subjectId:subject.userId};
  }
  capabilities(input:Context){this.scope(input);const subject=parseIdentity(input.subject);return {contractVersion:1 as const,projectId:input.projectId,enabled:true,canAnswer:permissionsFor(subject,this.options.tenantId,input.projectId).includes('candidate:write')};}
  summary(input:Context){return this.options.reads.summary(this.scope(input));}
  tasks(input:Context&{query:unknown}){const scope=this.scope(input),query=CrewTaskQuerySchema.parse(input.query);return this.options.reads.tasks(scope,query);}
  questions(input:Context&{query:unknown}){const scope=this.scope(input),query=CrewQuestionQuerySchema.parse(input.query);return this.options.reads.questions(scope,query);}
  async answer(input:Context&{command:unknown}){
    const scope=this.scope(input,true),command=CrewAnswerCommandSchema.parse(input.command),key={tenantId:scope.tenantId,projectId:scope.projectId,taskId:command.taskId};
    const question=await this.options.reads.question(scope,command.taskId,command.questionId);if(!question.answerable)throw new CrewError('UNAVAILABLE');
    try{await this.options.collaboration.answerQuestion(key,command.questionId,scope.subjectId,command.value,command.expectedQuestionDigest);}
    catch(error){
      if(error instanceof AgentPersistenceError){if(['QUESTION_NOT_FOUND','AGENT_TASK_NOT_FOUND','AGENT_PROJECT_NOT_FOUND'].includes(error.code))throw new CrewError('NOT_FOUND');if(['STALE_QUESTION','QUESTION_CONFLICT','QUESTION_ALREADY_ANSWERED'].includes(error.code))throw new CrewError('CONFLICT');if(['INVALID_QUESTION_ANSWER','INVALID_COLLABORATION_INPUT'].includes(error.code))throw new CrewError('INVALID_INPUT');}
      throw new CrewError('STORAGE_FAILED');
    }
    return this.options.reads.question(scope,command.taskId,command.questionId);
  }
}
