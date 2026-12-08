import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {freeze} from '@camery/methods';
import {snapshotJson} from '@camery/methods/json';
import {Name} from '@camery/agents';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewHostEntrySchema,TrendReviewHostManifestSchema} from './review-host.js';
import {TrendsError} from './contracts.js';
import {trendDigest} from './data.js';
import {trendTransaction} from './transaction.js';
import {TrendReviewCatalogItemSchema} from '@camery/ir/trend-review-catalog';

export const TREND_REVIEW_REGISTRATION_BYTES=262144;
export const TrendReviewRegistryScopeSchema=z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema,subjectId:IntakeIdSchema});
export type TrendReviewRegistryScope=z.infer<typeof TrendReviewRegistryScopeSchema>;
const Key=TrendReviewRegistryScopeSchema.extend({taskId:Name}),List=TrendReviewRegistryScopeSchema.extend({after:Name.optional()});
const RegistrationFields=TrendReviewRegistryScopeSchema.extend({version:z.literal(1),entry:TrendReviewHostEntrySchema});
const matchesScope=(value:z.infer<typeof RegistrationFields>)=>TrendReviewHostManifestSchema.safeParse({tenantId:value.tenantId,projectId:value.projectId,subjectId:value.subjectId,entries:[value.entry]}).success;
const Registration=RegistrationFields.refine(matchesScope);
export const TrendReviewRegistrationSchema=RegistrationFields.extend({entryDigest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/)}).refine(matchesScope);
export type TrendReviewRegistration=z.infer<typeof TrendReviewRegistrationSchema>;
export const TrendReviewRegistryPageSchema=z.strictObject({items:z.array(z.strictObject({taskId:Name,entryDigest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/)})).max(20),nextAfterTaskId:Name.nullable()});
export type TrendReviewRegistryPage=z.infer<typeof TrendReviewRegistryPageSchema>;
export const TrendReviewRegistryCatalogSchema=z.strictObject({items:z.array(TrendReviewCatalogItemSchema).max(20),nextAfterTaskId:Name.nullable()});
export type TrendReviewRegistryCatalog=z.infer<typeof TrendReviewRegistryCatalogSchema>;
export interface TrendReviewTaskRegistry{
  read(input:TrendReviewRegistryScope&{taskId:string}):Promise<Readonly<TrendReviewRegistration>|null>;
  list(input:TrendReviewRegistryScope&{after?:string}):Promise<Readonly<TrendReviewRegistryPage>>;
  catalog?(input:TrendReviewRegistryScope&{after?:string}):Promise<Readonly<TrendReviewRegistryCatalog>>;
  put(input:TrendReviewRegistryScope&{entry:z.infer<typeof TrendReviewHostEntrySchema>}):Promise<Readonly<TrendReviewRegistration>>;
}
function capture<S extends z.ZodType>(schema:S,input:unknown,operation:string,bytes=TREND_REVIEW_REGISTRATION_BYTES):Readonly<z.infer<S>>{
  try{return freeze(schema.parse(snapshotJson(input,bytes,16384)));}catch{throw new TrendsError('INVALID_INPUT',operation);}
}
export function captureTrendReviewRegistration(input:unknown):Readonly<TrendReviewRegistration>{
  try{
    const value=capture(TrendReviewRegistrationSchema,input,'trend review registration'),{entryDigest,...body}=value;
    if(trendDigest(body)!==entryDigest)throw new Error();return value;
  }catch{throw new TrendsError('STORAGE_FAILED','trend review registration binding');}
}
type Row={tenant_id:string;project_id:string;subject_id:string;task_id:string;entry_digest:string;record:unknown};
const fields='tenant_id,project_id,subject_id,task_id,entry_digest,record';
function stored(row:Row):Readonly<TrendReviewRegistration>{
  const value=captureTrendReviewRegistration(row.record);
  if(value.tenantId!==row.tenant_id||value.projectId!==row.project_id||value.subjectId!==row.subject_id||value.entry.taskId!==row.task_id||value.entryDigest!==row.entry_digest)throw new TrendsError('STORAGE_FAILED','trend review registration row binding');
  return value;
}
async function original(client:PoolClient,tenantId:string,taskId:string){
  const rows=await client.query<Row>(`SELECT ${fields} FROM camery_trends.review_tasks WHERE tenant_id=$1 AND task_id=$2`,[tenantId,taskId]);
  if(rows.rows.length>1)throw new TrendsError('STORAGE_FAILED','trend review registration cardinality');return rows.rows[0]?stored(rows.rows[0]):null;
}
/** Immutable trusted plans only. A registration never substitutes for real source, human review or a model receipt. */
export class PostgresTrendReviewTaskRegistry implements TrendReviewTaskRegistry{
  constructor(private readonly pool:Pool){}
  async put(input:Parameters<TrendReviewTaskRegistry['put']>[0]){
    const body=capture(Registration,{version:1,...input},'trend review task registration',TREND_REVIEW_REGISTRATION_BYTES-128),value=captureTrendReviewRegistration({...body,entryDigest:trendDigest(body)});
    return trendTransaction(this.pool,'register trend review task',false,null,async client=>{
      await client.query('INSERT INTO camery_trends.review_tasks(tenant_id,project_id,subject_id,task_id,entry_digest,record) VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT (tenant_id,task_id) DO NOTHING',[value.tenantId,value.projectId,value.subjectId,value.entry.taskId,value.entryDigest,JSON.stringify(value)]);
      const saved=await original(client,value.tenantId,value.entry.taskId);
      if(!saved)throw new TrendsError('STORAGE_FAILED','trend review task registration disappeared');
      if(saved.entryDigest!==value.entryDigest)throw new TrendsError('CONFIG_CONFLICT','immutable trend review task registration');return saved;
    });
  }
  async read(input:Parameters<TrendReviewTaskRegistry['read']>[0]){
    const key=capture(Key,input,'trend review registry key',4096);
    return trendTransaction(this.pool,'read trend review task registration',true,null,async client=>{
      const rows=await client.query<Row>(`SELECT ${fields} FROM camery_trends.review_tasks WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND task_id=$4`,[key.tenantId,key.projectId,key.subjectId,key.taskId]);
      if(rows.rows.length>1)throw new TrendsError('STORAGE_FAILED','owned trend review registry cardinality');if(!rows.rows[0])return null;
      const value=stored(rows.rows[0]);if(value.tenantId!==key.tenantId||value.projectId!==key.projectId||value.subjectId!==key.subjectId||value.entry.taskId!==key.taskId)throw new TrendsError('STORAGE_FAILED','owned trend review registry binding');return value;
    });
  }
  private async page(input:Parameters<TrendReviewTaskRegistry['list']>[0]){
    const query=capture(List,input,'trend review registry catalog',4096);
    return trendTransaction(this.pool,'list trend review task registrations',true,null,async client=>{
      const rows=await client.query<Row>(`SELECT ${fields} FROM camery_trends.review_tasks WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND task_id COLLATE "C">$4::text COLLATE "C" ORDER BY task_id COLLATE "C" LIMIT 21`,[query.tenantId,query.projectId,query.subjectId,query.after??'']);
      const values=rows.rows.map(row=>{const value=stored(row);if(value.tenantId!==query.tenantId||value.projectId!==query.projectId||value.subjectId!==query.subjectId)throw new TrendsError('STORAGE_FAILED','trend review registry catalog scope');return value;});
      return values;
    });
  }
  async list(input:Parameters<TrendReviewTaskRegistry['list']>[0]){
    const values=await this.page(input),items=values.slice(0,20).map(value=>({taskId:value.entry.taskId,entryDigest:value.entryDigest}));
    return capture(TrendReviewRegistryPageSchema,{items,nextAfterTaskId:values.length>20?items.at(-1)!.taskId:null},'trend review registry catalog response',32768);
  }
  async catalog(input:Parameters<TrendReviewTaskRegistry['list']>[0]){
    const values=await this.page(input),items=values.slice(0,20).map(value=>{const entry=value.entry,analysis=entry.command.analysis;return {taskId:entry.taskId,registrationDigest:value.entryDigest,kind:entry.launch?'public_intent':'legacy_task',role:entry.command.role,availableAt:entry.availableAt,sourceMode:analysis.mode,selector:analysis.query.selector,configVersion:analysis.query.configVersion,mechanismCount:analysis.query.mechanisms.length,presetLabel:entry.launch?.preparation.preset.label??null};});
    return capture(TrendReviewRegistryCatalogSchema,{items,nextAfterTaskId:values.length>20?items.at(-1)!.taskId:null},'trend review saved intent catalog response',65536);
  }
}
