import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {readProjectDatabaseSecret} from './config.js';
import {ProjectApplicationError} from './intent-contracts.js';

const fields=['CAMERY_TENANT_ID','CAMERY_PROJECT_INITIALIZATION_ENABLED','CAMERY_PROJECT_INITIALIZATION_DATABASE_URL_FILE','CAMERY_PROJECT_INITIALIZATION_DATABASE_URL'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- Installer-owned paths are data, never terminal control sequences.
export const InitializationFilePathSchema=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
export interface InitializationInstallerConfig{readonly tenantId:string;readonly databaseUrl:string;readonly newWritesEnabled:boolean}
export function captureInitializationInstallerEnvironment(env:Record<string,string|undefined>):Readonly<Record<string,string|undefined>>{try{return snapshotEnvironment(env,fields);}catch{throw new ProjectApplicationError('SOURCE_POLICY_MISSING','project initialization installer environment');}}
export async function readInitializationInstallerConfig(env:Record<string,string|undefined>):Promise<InitializationInstallerConfig>{
  try{const captured=captureInitializationInstallerEnvironment(env);if(captured['CAMERY_PROJECT_INITIALIZATION_DATABASE_URL']!==undefined)throw new Error();const tenantId=IntakeIdSchema.parse(captured['CAMERY_TENANT_ID']),file=InitializationFilePathSchema.parse(captured['CAMERY_PROJECT_INITIALIZATION_DATABASE_URL_FILE']),enabled=z.enum(['0','1']).default('0').parse(captured['CAMERY_PROJECT_INITIALIZATION_ENABLED']);const secret=await readProjectDatabaseSecret(file),databaseUrl=loadServerConfig({CAMERY_TENANT_ID:tenantId,CAMERY_DATABASE_URL:secret}).databaseUrl;return Object.freeze({tenantId,databaseUrl,newWritesEnabled:enabled==='1'});}catch{throw new ProjectApplicationError('SOURCE_POLICY_MISSING','project initialization installer configuration');}
}
