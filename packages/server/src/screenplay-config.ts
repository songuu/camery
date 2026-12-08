import {screenplayExecution} from '@camery/script/screenplay/node';
import {Id} from '@camery/script/contracts';
import {snapshotEnvironment} from './secret-config.js';
import {readBibleConfig,type BibleTextConfig} from './bible-config.js';

const settings=['ENABLED','PROJECT_ID','DATABASE_URL_FILE','TASK_DATABASE_URL_FILE','TEXT_CONFIG_FILE','TEXT_TOKEN_FILE','WORKER_ID','POLL_MS','RUNS_PER_ROUND'] as const;
const keys=['CAMERY_TENANT_ID','CAMERY_SCREENPLAY_AUTHOR_ID',...settings.map(name=>'CAMERY_SCREENPLAY_'+name)];
export interface ScreenplayDeploymentConfig{
  readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly screenplayDatabaseUrl:string;readonly taskDatabaseUrl:string;
  readonly text:BibleTextConfig|null;readonly workerId:string;readonly pollMs:number;readonly runsPerRound:number;
}
/** Share the bounded regular-file/secret reader; the screenplay domain separately validates its one-episode reservation. */
export async function readScreenplayConfig(env:Record<string,string|undefined>):Promise<ScreenplayDeploymentConfig|null>{
  try{
    const values=snapshotEnvironment(env,keys),mapped:Record<string,string|undefined>={CAMERY_TENANT_ID:values['CAMERY_TENANT_ID']};
    // Author delegation is explicit and separate from the shared Bible deployment vocabulary.
    if(values['CAMERY_SCREENPLAY_ENABLED']!=='1'&&values['CAMERY_SCREENPLAY_AUTHOR_ID']!==undefined)throw new Error();
    const authorId=values['CAMERY_SCREENPLAY_ENABLED']==='1'?Id.parse(values['CAMERY_SCREENPLAY_AUTHOR_ID']):undefined;
    for(const name of settings)mapped['CAMERY_BIBLE_'+name]=values['CAMERY_SCREENPLAY_'+name];
    if(values['CAMERY_SCREENPLAY_ENABLED']==='1'&&values['CAMERY_SCREENPLAY_WORKER_ID']===undefined)mapped['CAMERY_BIBLE_WORKER_ID']='screenplay-worker';
    const config=await readBibleConfig(mapped);if(!config)return null;if(authorId===undefined)throw new Error();
    if(config.text){const text=config.text;screenplayExecution({connectionId:text.connectionId,modelIdentity:text.modelIdentity,modeDigest:text.modeDigest,evidence:'live_model',modelTier:'balanced',currency:text.currency,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{}),limits:text.limits});}
    return Object.freeze({tenantId:config.tenantId,projectId:config.projectId,authorId,screenplayDatabaseUrl:config.bibleDatabaseUrl,taskDatabaseUrl:config.taskDatabaseUrl,text:config.text,workerId:config.workerId,pollMs:config.pollMs,runsPerRound:config.runsPerRound});
  }catch{throw new Error('Invalid Screenplay configuration');}
}
