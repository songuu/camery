import {open} from 'node:fs/promises';
import {z} from 'zod';
import {freeze} from '@camery/methods';
import {Name} from '@camery/agents';
import {snapshotEnvironment,readRuntimeConfig} from '../secret-config.js';
import {readBibleConfig,type BibleTextConfig} from '../bible-config.js';
import {readProjectConfig,readProjectDatabaseSecret,type ProjectDeploymentConfig} from '../projects/config.js';
import {readSharedCandidateHttpConfig} from '../projects/shared-candidate-http-config.js';
import type {SharedCandidateDeployment} from '../projects/shared-candidate-runtime.js';
import {TREND_REVIEW_HOST_BYTES,captureTrendReviewHostManifest,type TrendReviewHostManifest} from './review-host.js';

const prefix='CAMERY_TRENDS_REVIEW_';
const names=['ENABLED','WORKER_ID','MANIFEST_FILE','REGISTRY_ENABLED','ACCESS_DATABASE_URL_FILE','ACCESS_TOKEN_FILE','TRENDS_DATABASE_URL_FILE','TASK_DATABASE_URL_FILE','PROJECT_READER_DATABASE_URL_FILE','PROJECT_ADOPTION_DATABASE_URL_FILE','CANDIDATE_CATALOG_DATABASE_URL_FILE','CANDIDATE_OUTLINE_DATABASE_URL_FILE','CANDIDATE_SCREENPLAY_DATABASE_URL_FILE','TEXT_CONFIG_FILE','TEXT_TOKEN_FILE','POLL_MS','TASKS_PER_ROUND','RUN_TIMEOUT_MS'] as const;
const plainSecrets=['ACCESS_DATABASE_URL','ACCESS_TOKEN','TRENDS_DATABASE_URL','TASK_DATABASE_URL','PROJECT_READER_DATABASE_URL','PROJECT_ADOPTION_DATABASE_URL','CANDIDATE_CATALOG_DATABASE_URL','CANDIDATE_OUTLINE_DATABASE_URL','CANDIDATE_SCREENPLAY_DATABASE_URL','TEXT_TOKEN'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- Paths are deployment data and are never executed as shell commands.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
const Input=z.strictObject({workerId:Name,manifestFile:Path,accessDatabaseFile:Path,accessTokenFile:Path,trendsDatabaseFile:Path,taskDatabaseFile:Path,projectReaderFile:Path,projectAdoptionFile:Path,
  candidateCatalogFile:Path.optional(),candidateOutlineFile:Path.optional(),candidateScreenplayFile:Path.optional(),textFile:Path,tokenFile:Path,
  pollMs:z.coerce.number().int().min(50).max(60000),tasksPerRound:z.coerce.number().int().min(1).max(100),runTimeoutMs:z.coerce.number().int().min(1000).max(600000).optional()});
export interface TrendReviewWorkerDeployment{
  readonly tenantId:string;readonly workerId:string;readonly manifest:TrendReviewHostManifest;
  readonly accessDatabaseUrl:string;readonly accessToken:string;readonly trendsDatabaseUrl:string;readonly taskDatabaseUrl:string;
  readonly projects:ProjectDeploymentConfig;readonly candidates:SharedCandidateDeployment|null;readonly text:BibleTextConfig;
  readonly registryEnabled:boolean;
  readonly pollMs:number;readonly tasksPerRound:number;readonly runTimeoutMs:number;
}
async function readManifest(file:string){
  const handle=await open(file,'r');let bytes:Buffer;
  try{
    if(!(await handle.stat()).isFile())throw new Error();
    const chunks:Buffer[]=[];for await(const chunk of handle.createReadStream({start:0,end:TREND_REVIEW_HOST_BYTES,autoClose:false}))chunks.push(chunk as Buffer);
    bytes=Buffer.concat(chunks);if(bytes.length>TREND_REVIEW_HOST_BYTES)throw new Error();
  }finally{await handle.close();}
  return captureTrendReviewHostManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
/** Default off. Every credential is explicit; no API/admin fallback, session issuance or source-supplied configuration. */
export async function readTrendReviewWorkerConfig(env:Record<string,string|undefined>):Promise<Readonly<TrendReviewWorkerDeployment>|null>{
  try{
    const values=snapshotEnvironment(env,['CAMERY_TENANT_ID',...names.map(name=>prefix+name),...plainSecrets.map(name=>prefix+name)]),enabled=values[prefix+'ENABLED']??'0';
    if(!['0','1'].includes(enabled)||plainSecrets.some(name=>values[prefix+name]!==undefined))throw new Error();
    const registry=values[prefix+'REGISTRY_ENABLED']??'0';if(!['0','1'].includes(registry))throw new Error();const registryEnabled=registry==='1';
    if(enabled==='0'){if(names.some(name=>name!=='ENABLED'&&values[prefix+name]!==undefined))throw new Error();return null;}
    const input=Input.parse({workerId:values[prefix+'WORKER_ID'],manifestFile:values[prefix+'MANIFEST_FILE'],accessDatabaseFile:values[prefix+'ACCESS_DATABASE_URL_FILE'],accessTokenFile:values[prefix+'ACCESS_TOKEN_FILE'],trendsDatabaseFile:values[prefix+'TRENDS_DATABASE_URL_FILE'],taskDatabaseFile:values[prefix+'TASK_DATABASE_URL_FILE'],projectReaderFile:values[prefix+'PROJECT_READER_DATABASE_URL_FILE'],projectAdoptionFile:values[prefix+'PROJECT_ADOPTION_DATABASE_URL_FILE'],textFile:values[prefix+'TEXT_CONFIG_FILE'],tokenFile:values[prefix+'TEXT_TOKEN_FILE'],
      ...(values[prefix+'CANDIDATE_CATALOG_DATABASE_URL_FILE']===undefined?{}:{candidateCatalogFile:values[prefix+'CANDIDATE_CATALOG_DATABASE_URL_FILE']}),
      ...(values[prefix+'CANDIDATE_OUTLINE_DATABASE_URL_FILE']===undefined?{}:{candidateOutlineFile:values[prefix+'CANDIDATE_OUTLINE_DATABASE_URL_FILE']}),
      ...(values[prefix+'CANDIDATE_SCREENPLAY_DATABASE_URL_FILE']===undefined?{}:{candidateScreenplayFile:values[prefix+'CANDIDATE_SCREENPLAY_DATABASE_URL_FILE']}),
      pollMs:values[prefix+'POLL_MS']??'1000',tasksPerRound:values[prefix+'TASKS_PER_ROUND']??'20',...(values[prefix+'RUN_TIMEOUT_MS']===undefined?{}:{runTimeoutMs:values[prefix+'RUN_TIMEOUT_MS']})});
    const manifest=await readManifest(input.manifestFile),tenantId=values['CAMERY_TENANT_ID'];if(manifest.tenantId!==tenantId||manifest.entries.some(row=>row.launch))throw new Error();
    const candidateSources=new Set(manifest.entries.filter(row=>row.command.analysis.mode==='candidate').map(row=>row.command.analysis.sourceKind!));
    if(candidateSources.size>0&&!input.candidateCatalogFile||candidateSources.has('outline')&&!input.candidateOutlineFile||candidateSources.has('screenplay')&&!input.candidateScreenplayFile)throw new Error();
    if(!registryEnabled&&candidateSources.size===0&&(input.candidateCatalogFile||input.candidateOutlineFile||input.candidateScreenplayFile))throw new Error();
    if((input.candidateOutlineFile||input.candidateScreenplayFile)&&!input.candidateCatalogFile)throw new Error();
    const access=await readRuntimeConfig({CAMERY_TENANT_ID:tenantId,CAMERY_DATABASE_URL_FILE:input.accessDatabaseFile});
    const accessToken=await readProjectDatabaseSecret(input.accessTokenFile);if(!/^cmry_[A-Za-z0-9_-]{43}$(?![\s\S])/.test(accessToken))throw new Error();
    const projects=await readProjectConfig({CAMERY_TENANT_ID:tenantId,CAMERY_PROJECTS_ENABLED:'1',CAMERY_PROJECTS_READER_DATABASE_URL_FILE:input.projectReaderFile,CAMERY_PROJECTS_ADOPTION_DATABASE_URL_FILE:input.projectAdoptionFile});if(!projects)throw new Error();
    const candidates=candidateSources.size||input.candidateCatalogFile?await readSharedCandidateHttpConfig({CAMERY_TENANT_ID:tenantId,CAMERY_SHARED_CANDIDATES_ENABLED:'1',CAMERY_SHARED_CANDIDATES_CATALOG_DATABASE_URL_FILE:input.candidateCatalogFile,...(input.candidateOutlineFile?{CAMERY_SHARED_CANDIDATES_OUTLINE_DATABASE_URL_FILE:input.candidateOutlineFile}:{}),...(input.candidateScreenplayFile?{CAMERY_SHARED_CANDIDATES_SCREENPLAY_DATABASE_URL_FILE:input.candidateScreenplayFile}:{})},projects):null;
    const model=await readBibleConfig({CAMERY_TENANT_ID:tenantId,CAMERY_BIBLE_ENABLED:'1',CAMERY_BIBLE_PROJECT_ID:manifest.projectId,CAMERY_BIBLE_DATABASE_URL_FILE:input.trendsDatabaseFile,CAMERY_BIBLE_TASK_DATABASE_URL_FILE:input.taskDatabaseFile,CAMERY_BIBLE_TEXT_CONFIG_FILE:input.textFile,CAMERY_BIBLE_TEXT_TOKEN_FILE:input.tokenFile,CAMERY_BIBLE_WORKER_ID:'trend-review-text-loader'});
    if(!model?.text||manifest.entries.some(row=>row.plan.taskBudget.currency!==model.text!.currency))throw new Error();
    // At most four decisions fit the original eight Agent spans; leave room for journal/source operations too.
    const minimumTimeout=Math.max(40000,4*model.text.timeoutMs+20000),runTimeoutMs=input.runTimeoutMs??Math.max(300000,minimumTimeout);if(runTimeoutMs<minimumTimeout||runTimeoutMs>600000)throw new Error();
    return freeze({tenantId:access.tenantId,workerId:input.workerId,manifest,registryEnabled,accessDatabaseUrl:access.databaseUrl,accessToken,trendsDatabaseUrl:model.bibleDatabaseUrl,taskDatabaseUrl:model.taskDatabaseUrl,projects,candidates:candidates?.deployment??null,text:model.text,pollMs:input.pollMs,tasksPerRound:input.tasksPerRound,runTimeoutMs});
  }catch{throw new Error('Invalid trend review worker configuration');}
}
