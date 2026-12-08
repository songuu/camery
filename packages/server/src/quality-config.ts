import {Id} from '@camery/script/contracts';
import {qualityExecution} from '@camery/script/quality/node';
import {snapshotEnvironment} from './secret-config.js';
import {readBibleConfig,type BibleTextConfig} from './bible-config.js';

const settings=['ENABLED','PROJECT_ID','DATABASE_URL_FILE','TASK_DATABASE_URL_FILE','TEXT_CONFIG_FILE','TEXT_TOKEN_FILE','WORKER_ID','POLL_MS','RUNS_PER_ROUND'] as const;
const phases=['story','continuity','production'] as const;
const roleKeys=phases.flatMap(phase=>['CAMERY_QUALITY_'+phase.toUpperCase()+'_TEXT_CONFIG_FILE','CAMERY_QUALITY_'+phase.toUpperCase()+'_TEXT_TOKEN_FILE']);
const keys=['CAMERY_TENANT_ID','CAMERY_QUALITY_AUTHOR_ID','CAMERY_QUALITY_BATCHES_PER_ROUND',...settings.map(name=>'CAMERY_QUALITY_'+name),...roleKeys];
export interface QualityDeploymentConfig {readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly qualityDatabaseUrl:string;readonly taskDatabaseUrl:string;readonly texts:Readonly<Record<typeof phases[number],BibleTextConfig|null>>;readonly workerId:string;readonly pollMs:number;readonly runsPerRound:number;readonly batchesPerRound:number}

/** Independent reviewer namespace; no writer model profile, installation or authority is inferred. */
export async function readQualityConfig(env:Record<string,string|undefined>):Promise<QualityDeploymentConfig|null>{
  try{
    const values=snapshotEnvironment(env,keys),mapped:Record<string,string|undefined>={CAMERY_TENANT_ID:values['CAMERY_TENANT_ID']};
    const enabled=values['CAMERY_QUALITY_ENABLED']==='1';
    if(!enabled&&(values['CAMERY_QUALITY_AUTHOR_ID']!==undefined||values['CAMERY_QUALITY_BATCHES_PER_ROUND']!==undefined||roleKeys.some(key=>values[key]!==undefined)))throw new Error();
    const authorId=enabled?Id.parse(values['CAMERY_QUALITY_AUTHOR_ID']):undefined,batchText=values['CAMERY_QUALITY_BATCHES_PER_ROUND']??'20';
    if(!/^[1-9][0-9]?$(?![\s\S])/.test(batchText)||Number(batchText)>50)throw new Error();
    for(const name of settings)mapped['CAMERY_BIBLE_'+name]=values['CAMERY_QUALITY_'+name];
    if(enabled&&values['CAMERY_QUALITY_WORKER_ID']===undefined)mapped['CAMERY_BIBLE_WORKER_ID']='quality-worker';
    const config=await readBibleConfig(mapped);if(!config)return null;if(authorId===undefined)throw new Error();
    const texts:Record<typeof phases[number],BibleTextConfig|null>={story:config.text,continuity:config.text,production:config.text};
    for(const phase of phases){
      const prefix='CAMERY_QUALITY_'+phase.toUpperCase(),file=values[prefix+'_TEXT_CONFIG_FILE'],token=values[prefix+'_TEXT_TOKEN_FILE'];
      if(file!==undefined||token!==undefined){
        const role=await readBibleConfig({...mapped,CAMERY_BIBLE_TEXT_CONFIG_FILE:file??mapped['CAMERY_BIBLE_TEXT_CONFIG_FILE'],CAMERY_BIBLE_TEXT_TOKEN_FILE:token??mapped['CAMERY_BIBLE_TEXT_TOKEN_FILE']});
        if(!role||role.tenantId!==config.tenantId||role.projectId!==config.projectId||role.bibleDatabaseUrl!==config.bibleDatabaseUrl||role.taskDatabaseUrl!==config.taskDatabaseUrl)throw new Error();
        texts[phase]=role.text;
      }
      const text=texts[phase];if(text)qualityExecution({connectionId:text.connectionId,modelIdentity:text.modelIdentity,modeDigest:text.modeDigest,evidence:'live_model',modelTier:'balanced',currency:text.currency,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{}),limits:text.limits},0);
    }
    return Object.freeze({tenantId:config.tenantId,projectId:config.projectId,authorId,qualityDatabaseUrl:config.bibleDatabaseUrl,taskDatabaseUrl:config.taskDatabaseUrl,texts:Object.freeze(texts),workerId:config.workerId,pollMs:config.pollMs,runsPerRound:config.runsPerRound,batchesPerRound:Number(batchText)});
  }catch{throw new Error('Invalid Quality worker configuration');}
}
