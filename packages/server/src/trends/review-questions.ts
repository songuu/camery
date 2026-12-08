import {z} from 'zod';
import {createQuestion,Name} from '@camery/agents';
import {Pin} from '@camery/methods';
import {TrendReviewOriginalQuestionSchema,TrendReviewQuestionGateSchema,TREND_REVIEW_QUESTIONS_SNAPSHOT_BYTES,type TrendReviewQuestionGate} from '@camery/ir/trend-review-questions';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import type {loadRegisteredTrendReviewJournal} from './review-progress.js';

type Journal=Extract<Awaited<ReturnType<typeof loadRegisteredTrendReviewJournal>>,{state:'recorded'}>;
const Hash=Pin.shape.digest,Driver=z.object({identity:Name,digest:Hash,evidence:z.literal('live_model')}),Host=z.object({agent:Pin,driver:Driver});
const Policy=z.object({agent:Pin,driver:Driver,binding:z.object({tenantId:Name,projectId:Name,taskId:Name,logicalTaskId:Name,objectIds:z.array(Name).min(1).max(2)})});
const Call=z.object({policy:z.unknown(),name:Name,pin:Hash});
const Action=z.strictObject({kind:z.literal('question'),prompt:TrendReviewOriginalQuestionSchema.shape.prompt,choices:TrendReviewOriginalQuestionSchema.shape.choices});
const Result=z.object({kind:z.literal('result'),outcome:z.literal('completed'),output:Action});
const Answer=z.strictObject({questionDigest:Hash,answer:z.string()});
const gateKey=/^agent\.([1357])\.question$(?![\s\S])/;
function failed(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','trend review question '+operation);}
function capture<S extends z.ZodType>(schema:S,input:unknown,operation:string):z.infer<S>{try{return captureProjectCommand(schema,input,'trend review question '+operation,TREND_REVIEW_QUESTIONS_SNAPSHOT_BYTES);}catch{failed(operation);}}
const hash=(input:unknown)=>projectCommandDigest(input,TREND_REVIEW_QUESTIONS_SNAPSHOT_BYTES,'trend review original question');

/** Read real original gates and completed decisions; historical profiles need no current Agent registry or model. */
export function projectTrendReviewQuestions(loaded:Journal):TrendReviewQuestionGate[]{
  const gates=loaded.steps.filter(step=>step.kind==='gate');if(gates.length>4||gates.some(step=>!gateKey.test(step.key)))failed('bounded original gates');
  if(!gates.length)return [];
  const host=loaded.host,bind=loaded.steps.find(step=>step.key==='agent.bind');
  if(loaded.planState!=='recorded'||!host||!bind||bind.kind!=='replayable'||bind.status!=='completed')failed('original runtime binding missing');
  const pins=capture(Host,host.input,'host profile'),policy=capture(Policy,bind.input,'agent policy'),resources=[...new Set([loaded.command.analysis.query.selector.objectId,...(loaded.command.analysis.candidateId?[loaded.command.analysis.candidateId]:[])])];
  if(hash(pins.agent)!==hash(policy.agent)||pins.agent.id!==`trend-${loaded.command.role}`||hash(pins.driver)!==hash(policy.driver)||policy.binding.tenantId!==loaded.scope.tenantId||policy.binding.projectId!==loaded.scope.projectId||policy.binding.taskId!==loaded.scope.taskId||policy.binding.logicalTaskId!==(loaded.entry.plan.logicalTaskId??loaded.entry.taskId)||JSON.stringify(policy.binding.objectIds)!==JSON.stringify(resources))failed('original policy scope');
  return gates.toSorted((left,right)=>left.position-right.position).map(step=>{
    const position=Number(gateKey.exec(step.key)![1]),decision=loaded.steps.find(row=>row.key===`agent.${position-1}.decision`);
    if(!decision||decision.kind!=='external'||decision.status!=='completed'||decision.position>=step.position)failed('completed question decision');
    const call=capture(Call,decision.input,'decision input'),result=capture(Result,decision.output,'decision output'),question=capture(TrendReviewOriginalQuestionSchema,step.input,'original gate question');
    if(hash(call.policy)!==hash(bind.input)||call.name!==policy.driver.identity||call.pin!==policy.driver.digest||result.output.prompt!==question.prompt||JSON.stringify(result.output.choices)!==JSON.stringify(question.choices))failed('decision question binding');
    const original=createQuestion({questionId:question.questionId,taskId:question.taskId,scope:question.scope,objectIds:question.objectIds,prompt:question.prompt,choices:question.choices});
    if(hash(question)!==hash(original)||question.taskId!==policy.binding.logicalTaskId||question.scope.tenantId!==loaded.scope.tenantId||question.scope.projectId!==loaded.scope.projectId||JSON.stringify(question.objectIds)!==JSON.stringify(resources)||!['waiting','completed'].includes(step.status)||loaded.task.status==='succeeded'&&step.status!=='completed')failed('original question coherence');
    return capture(TrendReviewQuestionGateSchema,{gateKey:step.key,status:step.status,question,answer:step.status==='completed'?capture(Answer,step.output,'actual gate answer'):null},'gate projection');
  });
}
