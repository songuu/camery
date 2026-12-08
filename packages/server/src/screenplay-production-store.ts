import type {Pool,PoolClient} from 'pg';
import {Id} from '@camery/script/contracts';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandJson} from './projects/project-command-data.js';
import {projectCommandTransaction} from './projects/project-command-transaction.js';
import {SCREENPLAY_PRODUCTION_BYTES,ScreenplayProductionKeySchema,captureScreenplayProductionIntent,screenplayProductionDigest} from './screenplay-production-contracts.js';
import type {ScreenplayProductionKey,ScreenplayProductionIntent} from './screenplay-production-contracts.js';

const ids=(key:ScreenplayProductionKey)=>[key.tenantId,key.projectId,key.productionId];
const Catalog=ScreenplayProductionKeySchema.omit({productionId:true}).extend({authorId:Id,after:Id.optional()});
/** Internal deployment journal. Only the frozen intent is stored; progress comes from actual domain proofs. */
export class PostgresScreenplayProductionStore{
  constructor(private readonly pool:Pool){}
  private async original(client:PoolClient,key:ScreenplayProductionKey):Promise<Readonly<ScreenplayProductionIntent>|null>{
    const result=await client.query('SELECT tenant_id,project_id,production_id,author_id,digest,record FROM camery_projects.screenplay_productions WHERE tenant_id=$1 AND project_id=$2 AND production_id=$3',ids(key));
    if(!result.rows.length)return null;
    if(result.rows.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','screenplay production cardinality');
    return this.stored(result.rows[0],key);
  }
  private stored(row:Record<string,unknown>,key:ScreenplayProductionKey):Readonly<ScreenplayProductionIntent>{
    let intent:Readonly<ScreenplayProductionIntent>;
    try{intent=captureScreenplayProductionIntent(row.record);}catch{throw new ProjectApplicationError('STORAGE_FAILED','stored screenplay production intent');}
    if(row.tenant_id!==key.tenantId||row.project_id!==key.projectId||row.production_id!==key.productionId||intent.tenantId!==key.tenantId||intent.projectId!==key.projectId||intent.productionId!==key.productionId||row.author_id!==intent.authorId||row.digest!==screenplayProductionDigest(intent))throw new ProjectApplicationError('STORAGE_FAILED','screenplay production row binding');
    return intent;
  }
  async read(input:unknown){const key=captureProjectCommand(ScreenplayProductionKeySchema,input,'screenplay production key',2048);return projectCommandTransaction(this.pool,'screenplay production read',client=>this.original(client,key));}
  async list(input:unknown){
    const query=captureProjectCommand(Catalog,input,'screenplay production catalog',4096);
    return projectCommandTransaction(this.pool,'screenplay production catalog',async client=>{
      const result=await client.query('SELECT tenant_id,project_id,production_id,author_id,digest,record FROM camery_projects.screenplay_productions WHERE tenant_id=$1 AND project_id=$2 AND author_id=$3 AND production_id>$4 ORDER BY production_id LIMIT 21',[query.tenantId,query.projectId,query.authorId,query.after??'']);
      const items=result.rows.slice(0,20).map(row=>{const intent=this.stored(row,{tenantId:query.tenantId,projectId:query.projectId,productionId:row.production_id});if(intent.authorId!==query.authorId)throw new ProjectApplicationError('STORAGE_FAILED','screenplay production catalog author');return {productionId:intent.productionId,intentDigest:screenplayProductionDigest(intent),totalEpisodes:intent.episodes.length,outlinePlan:intent.outline.plan};});
      return {items,next:result.rows.length>20?items.at(-1)!.productionId:null};
    });
  }
  async put(input:unknown){
    const intent=captureScreenplayProductionIntent(input),key={tenantId:intent.tenantId,projectId:intent.projectId,productionId:intent.productionId},digest=screenplayProductionDigest(intent);
    return projectCommandTransaction(this.pool,'screenplay production freeze',async client=>{
      await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1,0::pg_catalog.int8))',[JSON.stringify(['camery_projects:screenplay-production',...ids(key)])]);
      const original=await this.original(client,key);
      if(original){if(screenplayProductionDigest(original)!==digest)throw new ProjectApplicationError('CONFLICT','immutable screenplay production intent');return original;}
      await client.query('INSERT INTO camery_projects.screenplay_productions(tenant_id,project_id,production_id,author_id,digest,record) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[...ids(key),intent.authorId,digest,projectCommandJson(intent,SCREENPLAY_PRODUCTION_BYTES)]);
      const saved=await this.original(client,key);if(!saved||screenplayProductionDigest(saved)!==digest)throw new ProjectApplicationError('STORAGE_FAILED','screenplay production committed binding');return saved;
    });
  }
}
