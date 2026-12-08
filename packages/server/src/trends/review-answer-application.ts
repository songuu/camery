import {authorize,parseIdentity,permissionsFor,AccessError} from '@camery/access';
import {createQuestion} from '@camery/agents';
import {DurableError} from '@camery/durable';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewAnswerCommandSchema,TrendReviewAnswerReceiptSchema,trendReviewAnswerSignalBody,TREND_REVIEW_ANSWER_BYTES,TREND_REVIEW_ANSWER_RECEIPT_BYTES,type TrendReviewAnswerCommand} from '@camery/ir/trend-review-answer';
import {TrendReviewOriginalQuestionSchema,type TrendReviewOriginalQuestion} from '@camery/ir/trend-review-questions';
import {TrendReviewTaskSchema} from '@camery/ir/trend-review-task';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureTrendReviewRegistration,type TrendReviewRegistration} from './review-task-registry.js';
import {registeredTrendReviewReceipt} from './review-start-receipt.js';
import {loadRegisteredTrendReviewJournal} from './review-progress.js';
import {projectTrendReviewQuestions} from './review-questions.js';
import type {TrendReviewStartOptions} from './review-start-options.js';
import type {TrendReviewStoredAnswer} from './review-answer-store.js';

interface Context{subject:unknown;projectId:string}
const hash=(input:unknown)=>projectCommandDigest(input,262144,'trend review original answer');
function storage(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','trend review answer '+operation);}
export class TrendReviewAnswerApplication{
  constructor(private readonly tenantId:string,private readonly options?:TrendReviewStartOptions){if(options&&options.tenantId!==tenantId)throw new Error('Trend answer tenant mismatch');}
  private context(input:Context,mode:'read'|'write'|'capabilities'='read'){
    const subject=parseIdentity(input.subject),projectId=captureProjectCommand(IntakeIdSchema,input.projectId,'trend answer project',4096);authorize(subject,this.tenantId,projectId,mode==='write'?'candidate:write':'project:read');
    if(mode!=='capabilities'&&this.options&&this.options.projectId!==projectId)throw new AccessError('FORBIDDEN');return {subject,scope:{tenantId:this.tenantId,projectId,subjectId:subject.userId}};
  }
  capabilities(input:Context){const context=this.context(input,'capabilities'),enabled=!!this.options?.answers&&this.options.projectId===context.scope.projectId;return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled,canAnswer:enabled&&this.options!.answers!.enabled&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:write'),readOnly:true as const};}
  private async original(context:ReturnType<TrendReviewAnswerApplication['context']>,input:unknown){
    const command=captureProjectCommand(TrendReviewAnswerCommandSchema,input,'trend review answer command',TREND_REVIEW_ANSWER_BYTES),options=this.options;if(!options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review original registry unavailable');
    const value=await options.registry.read({...context.scope,taskId:command.command.taskId});if(!value)throw new ProjectApplicationError('NOT_FOUND','original trend review intent');
    const registration=captureTrendReviewRegistration(value),start=registeredTrendReviewReceipt(context.scope,registration,command.command);
    if(registration.entryDigest!==command.expectedRegistrationDigest)throw new ProjectApplicationError('CONFLICT','original answer registration changed');
    if(command.signalId!==`trend-answer_${hash(trendReviewAnswerSignalBody(context.scope.tenantId,context.scope.projectId,context.scope.subjectId,command))}`)throw new ProjectApplicationError('INVALID_INPUT','original answer signal identity');
    if(!options.answers)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','trend review answer storage unavailable');
    return {command,registration,start,port:options.answers,key:{tenantId:context.scope.tenantId,taskId:command.command.taskId,signalId:command.signalId}};
  }
  private receipt(record:TrendReviewStoredAnswer,registration:Readonly<TrendReviewRegistration>,command:TrendReviewAnswerCommand,start:ReturnType<typeof registeredTrendReviewReceipt>){
    let question:TrendReviewOriginalQuestion;try{question=captureProjectCommand(TrendReviewOriginalQuestionSchema,record.question,'stored original answer question',TREND_REVIEW_ANSWER_RECEIPT_BYTES);const original=createQuestion({questionId:question.questionId,taskId:question.taskId,scope:question.scope,objectIds:question.objectIds,prompt:question.prompt,choices:question.choices});if(hash(question)!==hash(original))storage('question digest');const task=captureProjectCommand(TrendReviewTaskSchema,record.taskInput,'stored answered task',TREND_REVIEW_ANSWER_BYTES);if(hash(task)!==hash(registration.entry.command))storage('original task input');}catch{storage('stored question or task binding');}
    const signal=record.signal;
    if(record.gateKind!=='gate'||record.gateStatus!=='completed'||record.workflow!==`camery.trends.review.${registration.entry.command.role}`||record.version!==1||record.maxAttempts!==registration.entry.maxAttempts||hash(record.gateOutput)!==hash(signal.value)||signal.tenantId!==start.tenantId||signal.taskId!==start.taskId||signal.actorId!==start.subjectId||signal.value.questionDigest!==question.questionDigest||!question.choices.includes(signal.value.answer))storage('stored gate signal binding');
    if(signal.signalId!==command.signalId||signal.gateKey!==command.gateKey||signal.value.questionDigest!==command.expectedQuestionDigest||signal.value.answer!==command.answer)throw new ProjectApplicationError('CONFLICT','original question already has a different answer');
    const body={contractVersion:1,start,commandDigest:hash(command),question,signal,sourceStatus:'stored_original_gate_signal',effect:'original_gate_released',taskCurrentState:'not_loaded',budgetCurrentState:'not_loaded',humanDecision:'pending'};
    return captureProjectCommand(TrendReviewAnswerReceiptSchema,{...body,receiptDigest:hash(body)},'original answer receipt',TREND_REVIEW_ANSWER_RECEIPT_BYTES);
  }
  async record(input:Context&{command:unknown}){const context=this.context(input),original=await this.original(context,input.command),saved=await original.port.read(original.key);if(!saved)throw new ProjectApplicationError('NOT_FOUND','original answer signal not found at read');return this.receipt(saved,original.registration,original.command,original.start);}
  async answer(input:Context&{command:unknown}){
    const context=this.context(input,'write'),original=await this.original(context,input.command),{command,registration,start,port,key}=original,prior=await port.read(key);
    if(prior)return this.receipt(prior,registration,command,start);
    if(!port.enabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','new trend review answers disabled');
    const loaded=await loadRegisteredTrendReviewJournal({journal:port.journal},registration);if(loaded.state!=='recorded')throw new ProjectApplicationError('NOT_FOUND','original answer task not found');
    const gate=projectTrendReviewQuestions(loaded).find(row=>row.gateKey===command.gateKey);if(!gate)throw new ProjectApplicationError('NOT_FOUND','original question gate');
    if(loaded.task.status!=='waiting'||gate.status!=='waiting'||gate.question.questionDigest!==command.expectedQuestionDigest)throw new ProjectApplicationError('CONFLICT','original question no longer waiting');
    if(!gate.question.choices.includes(command.answer))throw new ProjectApplicationError('INVALID_INPUT','answer outside original choices');
    let failure:unknown;try{await port.signal({tenantId:key.tenantId,taskId:key.taskId,gateKey:command.gateKey,signalId:command.signalId,actorId:context.subject.userId,value:{questionDigest:command.expectedQuestionDigest,answer:command.answer}});}catch(error){failure=error;}
    // A lost commit response may already have released the original gate. Read once; never emit a replacement signal.
    const saved=await port.read(key);if(saved)return this.receipt(saved,registration,command,start);
    if(failure instanceof DurableError&&['SIGNAL_CONFLICT','GATE_NOT_WAITING'].includes(failure.code))throw new ProjectApplicationError('CONFLICT','original answer signal conflict');
    storage('signal result unconfirmed');
  }
}
