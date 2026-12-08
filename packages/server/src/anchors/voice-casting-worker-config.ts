import {z} from 'zod';
import {VoiceCastingPreparationSchema} from '@camery/ir/voice-casting';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {readProjectDatabaseSecret} from '../projects/config.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingDeploymentSchema} from './voice-casting-catalog.js';
import {VoiceCastingConnectionsSchema,voiceCastingInstalledConnectionIdentity} from './voice-casting-connections.js';
import {VoiceCastingReferenceFilesSchema} from './voice-casting-reference-files.js';
import {VoiceCastingInputFilesSchema} from './voice-casting-input-files.js';
import {VoiceCastingWorkflowLimitsSchema} from './voice-casting-workflow.js';
import {CastingWorkerFilePathSchema,readCastingWorkerJson} from './casting-worker-config.js';

export const VOICE_CASTING_WORKER_CONFIG_BYTES=20_971_520;
const Id=VoiceCastingPreparationSchema.shape.tenantId;
export const VoiceCastingWorkerFileSchema=z.strictObject({schema:z.literal('camery.voice-casting-worker/v1'),tenantId:Id,workerId:Id,deployment:VoiceCastingDeploymentSchema,connections:VoiceCastingConnectionsSchema,referenceFiles:VoiceCastingReferenceFilesSchema,inputFiles:VoiceCastingInputFilesSchema,limits:VoiceCastingWorkflowLimitsSchema,permitPollMs:z.int().min(50).max(60_000)}).superRefine((config,ctx)=>{
  if([config.deployment.tenantId,config.connections.tenantId,config.referenceFiles.tenantId,config.inputFiles.tenantId].some(value=>value!==config.tenantId))ctx.addIssue({code:'custom',message:'Voice worker modules require one installed tenant'});
  const connections=new Map(config.connections.connections.map(value=>[value.connectionId,value])),roots=new Set(config.referenceFiles.projects.map(value=>value.projectKey)),inputs=new Map(config.inputFiles.connections.map(value=>[value.connectionId,value]));
  for(const root of config.inputFiles.connections){const connection=connections.get(root.connectionId);if(!connection){ctx.addIssue({code:'custom',message:'Input root requires its explicit installed connection'});continue;}const identity=voiceCastingInstalledConnectionIdentity(config.tenantId,connection);if(identity.physicalDigest!==root.physicalConnectionDigest||identity.configurationDigest!==root.connectionConfigurationDigest)ctx.addIssue({code:'custom',message:'Input root must pin the exact physical instance and canonical connection configuration'});}
  for(const installed of config.deployment.profiles){const connection=connections.get(installed.profile.connectionId),references=Object.keys(installed.profile.referenceParameters).length>0;if(!connection||!connection.connectorProfiles.includes(installed.profile.connectorProfile)||installed.projectKeys.some(project=>!connection.projectKeys.includes(project))||references&&(!inputs.has(installed.profile.connectionId)||installed.projectKeys.some(project=>!roots.has(project))))ctx.addIssue({code:'custom',message:'Installed voice profiles require explicit project/connector and reference roots'});}
});
export const VoiceCastingWorkerRuntimeSchema=VoiceCastingWorkerFileSchema.safeExtend({databaseUrl:z.string().min(1).max(8192)});
export type VoiceCastingWorkerConfig=z.infer<typeof VoiceCastingWorkerRuntimeSchema>;
const keys=['CAMERY_TENANT_ID','CAMERY_VOICE_CASTING_WORKER_ENABLED','CAMERY_VOICE_CASTING_WORKER_CONFIG_FILE','CAMERY_VOICE_CASTING_WORKER_DATABASE_URL_FILE','CAMERY_VOICE_CASTING_WORKER_CONFIG','CAMERY_VOICE_CASTING_WORKER_DATABASE_URL'] as const;
export function captureVoiceCastingWorkerEnvironment(environment:Record<string,string|undefined>){return snapshotEnvironment(environment,keys);}
/** Explicit invocation only. Disabled workers read neither JSON nor database credentials. */
export async function readVoiceCastingWorkerConfig(environment:Record<string,string|undefined>):Promise<VoiceCastingWorkerConfig|null>{
  try{
    const values=captureVoiceCastingWorkerEnvironment(environment),enabled=values['CAMERY_VOICE_CASTING_WORKER_ENABLED']??'0';if(values['CAMERY_VOICE_CASTING_WORKER_CONFIG']!==undefined||values['CAMERY_VOICE_CASTING_WORKER_DATABASE_URL']!==undefined)throw new Error();
    if(enabled==='0'){if(keys.some(key=>key!=='CAMERY_TENANT_ID'&&key!=='CAMERY_VOICE_CASTING_WORKER_ENABLED'&&values[key]!==undefined))throw new Error();return null;}if(enabled!=='1')throw new Error();
    const tenantId=Id.parse(values['CAMERY_TENANT_ID']),configFile=CastingWorkerFilePathSchema.parse(values['CAMERY_VOICE_CASTING_WORKER_CONFIG_FILE']),databaseFile=CastingWorkerFilePathSchema.parse(values['CAMERY_VOICE_CASTING_WORKER_DATABASE_URL_FILE']);
    const config=captureProjectCommand(VoiceCastingWorkerFileSchema,await readCastingWorkerJson(configFile,VOICE_CASTING_WORKER_CONFIG_BYTES),'voice worker complete installation',VOICE_CASTING_WORKER_CONFIG_BYTES);if(config.tenantId!==tenantId)throw new Error();
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(databaseFile)}).databaseUrl;return captureProjectCommand(VoiceCastingWorkerRuntimeSchema,{...config,databaseUrl},'voice worker complete runtime configuration',VOICE_CASTING_WORKER_CONFIG_BYTES+16_384);
  }catch{throw new ProjectApplicationError('INVALID_INPUT','voice worker configuration');}
}
