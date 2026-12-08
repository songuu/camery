import {Id} from '@camery/compliance';
import {scanExecution} from '@camery/compliance/node';
import {snapshotEnvironment} from './secret-config.js';
import {readBibleConfig,type BibleTextConfig} from './bible-config.js';

const settings=['ENABLED','PROJECT_ID','DATABASE_URL_FILE','TASK_DATABASE_URL_FILE','TEXT_CONFIG_FILE','TEXT_TOKEN_FILE','WORKER_ID','POLL_MS','RUNS_PER_ROUND'] as const;
const keys=['CAMERY_TENANT_ID','CAMERY_COMPLIANCE_AUTHOR_ID',...settings.map(name=>'CAMERY_COMPLIANCE_'+name)];
export interface ComplianceDeploymentConfig {readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly complianceDatabaseUrl:string;readonly taskDatabaseUrl:string;readonly text:BibleTextConfig|null;readonly workerId:string;readonly pollMs:number;readonly runsPerRound:number}

/** The worker consumes immutable run policies; configuring a model does not activate or sign legal rules. */
export async function readComplianceConfig(env:Record<string,string|undefined>):Promise<ComplianceDeploymentConfig|null>{
  try{
    const values=snapshotEnvironment(env,keys),mapped:Record<string,string|undefined>={CAMERY_TENANT_ID:values['CAMERY_TENANT_ID']},enabled=values['CAMERY_COMPLIANCE_ENABLED']==='1';
    if(!enabled&&values['CAMERY_COMPLIANCE_AUTHOR_ID']!==undefined)throw new Error();const authorId=enabled?Id.parse(values['CAMERY_COMPLIANCE_AUTHOR_ID']):undefined;
    for(const name of settings)mapped['CAMERY_BIBLE_'+name]=values['CAMERY_COMPLIANCE_'+name];
    if(enabled&&values['CAMERY_COMPLIANCE_WORKER_ID']===undefined)mapped['CAMERY_BIBLE_WORKER_ID']='compliance-worker';
    const config=await readBibleConfig(mapped);if(!config)return null;if(authorId===undefined)throw new Error();
    if(config.text){const text=config.text;scanExecution({connectionId:text.connectionId,modelIdentity:text.modelIdentity,modeDigest:text.modeDigest,evidence:'live_model',modelTier:'balanced',currency:text.currency,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{}),limits:text.limits},1);}
    return Object.freeze({tenantId:config.tenantId,projectId:config.projectId,authorId,complianceDatabaseUrl:config.bibleDatabaseUrl,taskDatabaseUrl:config.taskDatabaseUrl,text:config.text,workerId:config.workerId,pollMs:config.pollMs,runsPerRound:config.runsPerRound});
  }catch{throw new Error('Invalid Compliance worker configuration');}
}
