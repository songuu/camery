import type {Pool,PoolClient} from 'pg';
import {Id} from '@camery/script/contracts';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandJson} from './projects/project-command-data.js';
import {projectCommandTransaction} from './projects/project-command-transaction.js';
import {ADAPTATION_PRODUCTION_BYTES,AdaptationProductionKeySchema,captureAdaptationProductionIntent,adaptationProductionDigest,adaptationProductionIdentity} from './adaptation-production-contracts.js';
import type {AdaptationProductionKey,AdaptationProductionIntent} from './adaptation-production-contracts.js';

const ids=(key:AdaptationProductionKey)=>[key.tenantId,key.projectId,key.productionId];
const Catalog=AdaptationProductionKeySchema.omit({productionId:true}).extend({authorId:Id,after:Id.optional()});
/** Trusted internal journal. Saved plans never stand in for actual source, review or adoption proofs. */
export class PostgresAdaptationProductionStore{
  constructor(private readonly pool:Pool){}
  private stored(row:Record<string,unknown>,key:AdaptationProductionKey):Readonly<AdaptationProductionIntent>{
    let intent:Readonly<AdaptationProductionIntent>;
    try{intent=captureAdaptationProductionIntent(row.record);}catch{throw new ProjectApplicationError('STORAGE_FAILED','stored adaptation production intent');}
    if(row.tenant_id!==key.tenantId||row.project_id!==key.projectId||row.production_id!==key.productionId||intent.tenantId!==key.tenantId||intent.projectId!==key.projectId||intent.productionId!==key.productionId||row.author_id!==intent.authorId||row.digest!==adaptationProductionDigest(intent))throw new ProjectApplicationError('STORAGE_FAILED','adaptation production row binding');
    return intent;
  }
  private async original(client:PoolClient,key:AdaptationProductionKey):Promise<Readonly<AdaptationProductionIntent>|null>{
    const result=await client.query('SELECT tenant_id,project_id,production_id,author_id,digest,record FROM camery_projects.adaptation_productions WHERE tenant_id=$1 AND project_id=$2 AND production_id=$3',ids(key));
    if(!result.rows.length)return null;
    if(result.rows.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','adaptation production cardinality');
    return this.stored(result.rows[0],key);
  }
  async read(input:unknown){
    const key=captureProjectCommand(AdaptationProductionKeySchema,input,'adaptation production key',2048);
    return projectCommandTransaction(this.pool,'adaptation production read',client=>this.original(client,key));
  }
  async list(input:unknown){
    const query=captureProjectCommand(Catalog,input,'adaptation production catalog',4096);
    return projectCommandTransaction(this.pool,'adaptation production catalog',async client=>{
      const result=await client.query('SELECT tenant_id,project_id,production_id,author_id,digest,record FROM camery_projects.adaptation_productions WHERE tenant_id=$1 AND project_id=$2 AND author_id=$3 AND production_id>$4 ORDER BY production_id LIMIT 21',[query.tenantId,query.projectId,query.authorId,query.after??'']);
      const items=result.rows.slice(0,20).map(row=>{
        const intent=this.stored(row,{tenantId:query.tenantId,projectId:query.projectId,productionId:row.production_id});
        if(intent.authorId!==query.authorId)throw new ProjectApplicationError('STORAGE_FAILED','adaptation production catalog author');
        return Object.freeze({productionId:intent.productionId,intentDigest:adaptationProductionDigest(intent),...adaptationProductionIdentity(intent)});
      });
      return Object.freeze({items:Object.freeze(items),next:result.rows.length>20?items.at(-1)!.productionId:null});
    });
  }
  async put(input:unknown){
    const intent=captureAdaptationProductionIntent(input),key={tenantId:intent.tenantId,projectId:intent.projectId,productionId:intent.productionId},digest=adaptationProductionDigest(intent);
    return projectCommandTransaction(this.pool,'adaptation production freeze',async client=>{
      await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1,0::pg_catalog.int8))',[JSON.stringify(['camery_projects:adaptation-production',...ids(key)])]);
      const original=await this.original(client,key);
      if(original){if(adaptationProductionDigest(original)!==digest)throw new ProjectApplicationError('CONFLICT','immutable adaptation production intent');return original;}
      await client.query('INSERT INTO camery_projects.adaptation_productions(tenant_id,project_id,production_id,author_id,digest,record) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[...ids(key),intent.authorId,digest,projectCommandJson(intent,ADAPTATION_PRODUCTION_BYTES)]);
      const saved=await this.original(client,key);
      if(!saved||adaptationProductionDigest(saved)!==digest)throw new ProjectApplicationError('STORAGE_FAILED','adaptation production committed binding');
      return saved;
    });
  }
}
