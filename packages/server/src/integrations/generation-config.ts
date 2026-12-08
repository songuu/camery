import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {z} from 'zod';
import {ModeDefinition} from '@camery/model-modes';
import {parseStrictJson} from '@camery/ir/node';
import {GenerationWorkflowSchema} from '@camery/ir/integration-generation';
import {WorkbenchDraftKeySchema} from '@camery/ir/workbench-author-types';
import {GenerationConnectionsSchema} from './generation-connections.js';
import {GenerationBudgetPolicySchema} from './generation-resources.js';
import {GenerationWorkflowLimitsSchema} from './generation-workflow.js';
import {CastingReferenceFilesSchema} from '../anchors/casting-reference-files.js';
import {CastingImageProbeConfigSchema} from '../anchors/casting-image-probe.js';
import {readProjectDatabaseSecret,type ProjectDeploymentConfig} from '../projects/config.js';
import {loadServerConfig} from '../config.js';
import {snapshotEnvironment} from '../secret-config.js';
import {generationCapture,GenerationError} from './generation-data.js';

export const GENERATION_DEPLOYMENT_BYTES=20971520;
// oxlint-disable-next-line eslint/no-control-regex -- Deployment paths cannot contain control characters.
const Path=z.string().min(1).max(4096).refine(value=>isAbsolute(value)&&!/[\u0000-\u001f\u007f]/.test(value));
export const GenerationDeploymentSchema=z.strictObject({schema:z.literal('camery.generation-runtime/v1'),tenantId:WorkbenchDraftKeySchema,connections:GenerationConnectionsSchema,modes:z.array(ModeDefinition).min(1).max(64),workflowFiles:z.array(z.strictObject({connectionId:GenerationConnectionsSchema.shape.connections.element.shape.connectionId,file:Path})).min(1).max(32).refine(rows=>new Set(rows.map(row=>row.connectionId)).size===rows.length),referenceFiles:CastingReferenceFilesSchema,imageProbe:CastingImageProbeConfigSchema,budget:GenerationBudgetPolicySchema,workflow:GenerationWorkflowSchema,limits:GenerationWorkflowLimitsSchema,preparationTtlMs:z.int().min(1000).max(900000),worker:z.strictObject({enabled:z.boolean().default(true),id:WorkbenchDraftKeySchema,pollMs:z.int().min(100).max(60000),leaseMs:z.int().min(5000).max(300000),runTimeoutMs:z.int().min(2000).max(900000)})}).refine(value=>value.connections.tenantId===value.tenantId&&value.referenceFiles.tenantId===value.tenantId&&value.worker.runTimeoutMs>Math.max(value.limits.submitTimeoutMs,value.limits.observeTimeoutMs));
export type GenerationRuntimeConfig={deployment:z.infer<typeof GenerationDeploymentSchema>;databaseUrl:string;workflows:readonly {connectionId:string;bytes:Uint8Array}[]};
export async function readGenerationBytes(file:string,maximum:number){const path=generationCapture(Path,file,8192),handle=await open(path,'r');try{const before=await handle.stat();if(!before.isFile()||before.size===0||before.size>maximum)throw new GenerationError('INPUT_LIMIT','complete generation configuration file');let size=0;const chunks:Buffer[]=[];for await(const raw of handle.createReadStream({start:0,end:maximum,autoClose:false})){const chunk=raw as Buffer;size+=chunk.length;if(size>maximum)throw new GenerationError('INPUT_LIMIT','complete generation file grew beyond limit');chunks.push(chunk);}if(size===0)throw new GenerationError('INVALID_INPUT','empty generation file');return new Uint8Array(Buffer.concat(chunks,size));}finally{await handle.close();}}
const fields=['CAMERY_TENANT_ID','CAMERY_GENERATION_ENABLED','CAMERY_GENERATION_CONFIG_FILE','CAMERY_GENERATION_DATABASE_URL_FILE','CAMERY_GENERATION_CONFIG','CAMERY_GENERATION_DATABASE_URL'] as const;
/** Default API startup reads these explicit installation files only when the generation feature is enabled. */
export async function readGenerationConfig(environment:Record<string,string|undefined>,projects:ProjectDeploymentConfig|null):Promise<GenerationRuntimeConfig|null>{
  try{const values=snapshotEnvironment(environment,fields),enabled=values['CAMERY_GENERATION_ENABLED']??'0';if(values['CAMERY_GENERATION_CONFIG']!==undefined||values['CAMERY_GENERATION_DATABASE_URL']!==undefined)throw new Error();if(enabled==='0'){if(fields.some(key=>!['CAMERY_TENANT_ID','CAMERY_GENERATION_ENABLED'].includes(key)&&values[key]!==undefined))throw new Error();return null;}if(enabled!=='1'||!projects)throw new Error();const tenant=generationCapture(WorkbenchDraftKeySchema,values['CAMERY_TENANT_ID'],256),file=generationCapture(Path,values['CAMERY_GENERATION_CONFIG_FILE'],8192),secret=generationCapture(Path,values['CAMERY_GENERATION_DATABASE_URL_FILE'],8192),expected=new URL(projects.adoptionDatabaseUrl),projectTenant=projects.tenantId;
    const deployment=generationCapture(GenerationDeploymentSchema,parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(await readGenerationBytes(file,GENERATION_DEPLOYMENT_BYTES))),GENERATION_DEPLOYMENT_BYTES);if(deployment.tenantId!==tenant||projectTenant!==tenant)throw new Error();const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:tenant,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(secret)}).databaseUrl,actual=new URL(databaseUrl);if(actual.hostname!==expected.hostname||(actual.port||'5432')!==(expected.port||'5432')||actual.pathname!==expected.pathname)throw new Error();
    const workflows:{connectionId:string;bytes:Uint8Array}[]=[];for(const item of deployment.workflowFiles)workflows.push({connectionId:item.connectionId,bytes:await readGenerationBytes(item.file,4194304)});return {deployment,databaseUrl,workflows};
  }catch{throw new GenerationError('INVALID_INPUT','generation installation configuration; preserve original files and database identity');}
}
