import {z} from 'zod';
import type {Pool} from 'pg';
import {PostgresDurableStore,type DurableStore} from '@camery/durable';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewAnswerSignalIdSchema,TrendReviewAnswerSignalSchema} from '@camery/ir/trend-review-answer';
import {TrendReviewStartCommandSchema} from '@camery/ir/trend-review-start';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

const Address=z.strictObject({tenantId:IntakeIdSchema,taskId:TrendReviewStartCommandSchema.shape.taskId,signalId:TrendReviewAnswerSignalIdSchema});
export interface TrendReviewStoredAnswer{signal:z.infer<typeof TrendReviewAnswerSignalSchema>;question:unknown;gateKind:string;gateStatus:string;gateOutput:unknown;workflow:string;version:number;maxAttempts:number;taskInput:unknown}
export interface TrendReviewAnswerPort{readonly enabled:boolean;readonly journal:Pick<DurableStore,'get'|'steps'>;read(input:z.infer<typeof Address>):Promise<TrendReviewStoredAnswer|null>;signal:DurableStore['signal']}
type Row={tenant_id:string;task_id:string;signal_id:string;step_key:string;actor_id:string;value:unknown;created_at:string;question:unknown;gate_kind:string;gate_status:string;gate_output:unknown;workflow:string;version:number;max_attempts:number;task_input:unknown};
/** Own explicit credential; existing immutable signal + actual gate/task proof, with no schema installation or grants. */
export function createTrendReviewAnswerPort(pool:Pool,enabled:boolean):TrendReviewAnswerPort{
  const durable=new PostgresDurableStore(pool);
  return Object.freeze({enabled,journal:Object.freeze({get:durable.get.bind(durable),steps:durable.steps.bind(durable)}),async signal(input:Parameters<DurableStore['signal']>[0]){if(!enabled)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','new original answers disabled');return durable.signal(input);},async read(input:z.infer<typeof Address>){
    const key=captureProjectCommand(Address,input,'original answer address',4096);let rows:Row[];
    try{rows=(await pool.query<Row>(`SELECT s.tenant_id,s.task_id,s.signal_id,s.step_key,s.actor_id,s.value,pg_catalog.to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,g.input AS question,g.kind AS gate_kind,g.status AS gate_status,g.output AS gate_output,t.workflow,t.version,t.max_attempts,t.input AS task_input
      FROM camery_durable.signals s JOIN camery_durable.steps g ON g.tenant_id=s.tenant_id AND g.task_id=s.task_id AND g.step_key=s.step_key
      JOIN camery_durable.tasks t ON t.tenant_id=s.tenant_id AND t.task_id=s.task_id WHERE s.tenant_id=$1 AND s.task_id=$2 AND s.signal_id=$3`,[key.tenantId,key.taskId,key.signalId])).rows;}catch{throw new ProjectApplicationError('STORAGE_FAILED','read original answer signal');}
    if(rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','original answer cardinality');const row=rows[0];if(!row)return null;
    let signal:z.infer<typeof TrendReviewAnswerSignalSchema>;try{signal=captureProjectCommand(TrendReviewAnswerSignalSchema,{tenantId:row.tenant_id,taskId:row.task_id,signalId:row.signal_id,gateKey:row.step_key,actorId:row.actor_id,value:row.value,createdAt:row.created_at},'stored answer signal',16384);}catch{throw new ProjectApplicationError('STORAGE_FAILED','stored answer shape');}
    if(signal.tenantId!==key.tenantId||signal.taskId!==key.taskId||signal.signalId!==key.signalId)throw new ProjectApplicationError('STORAGE_FAILED','stored answer address');
    return {signal,question:row.question,gateKind:row.gate_kind,gateStatus:row.gate_status,gateOutput:row.gate_output,workflow:row.workflow,version:row.version,maxAttempts:row.max_attempts,taskInput:row.task_input};
  }});
}
