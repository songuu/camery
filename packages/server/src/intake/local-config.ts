import {z} from 'zod';
import {snapshotEnvironment} from '../secret-config.js';
import {readProjectDatabaseSecret} from '../projects/config.js';
import {loadServerConfig} from '../config.js';
import {CollectorContextSchema,type CollectorContext} from './contracts.js';
import {IntakeFilePathSchema,readTrendIntakeFileBytes} from './local-files.js';

const fields=['ENABLED','COLLECTOR_FILE','DATABASE_URL_FILE','DATABASE_URL'] as const;
const Profile=CollectorContextSchema.omit({tenantId:true});
export interface TrendIntakeLocalDeployment{readonly tenantId:string;readonly databaseUrl:string;readonly collector:CollectorContext}
/** Deployment files share grammar across FILE, MCP and HTTP, with separate explicit switches and secret paths. */
export async function readTrendIntakeLocalConfig(env:Record<string,string|undefined>,transport:'MCP'|'FILE'|'HTTP'):Promise<Readonly<TrendIntakeLocalDeployment>|null>{
  if(transport!=='MCP'&&transport!=='FILE'&&transport!=='HTTP')throw new Error('Invalid trend intake local deployment transport');
  try{
    const prefix=`CAMERY_INTAKE_${transport}_`,values=snapshotEnvironment(env,['CAMERY_TENANT_ID',...fields.map(field=>prefix+field)]);
    const enabled=z.enum(['0','1']).default('0').parse(values[prefix+'ENABLED']);
    if(values[prefix+'DATABASE_URL']!==undefined)throw new Error();
    if(enabled==='0'){
      if(values[prefix+'COLLECTOR_FILE']!==undefined||values[prefix+'DATABASE_URL_FILE']!==undefined)throw new Error();
      return null;
    }
    const file=IntakeFilePathSchema.parse(values[prefix+'COLLECTOR_FILE']),databaseFile=IntakeFilePathSchema.parse(values[prefix+'DATABASE_URL_FILE']);
    const tenantId=CollectorContextSchema.shape.tenantId.parse(values['CAMERY_TENANT_ID']);
    const bytes=await readTrendIntakeFileBytes(file,32768,'collector deployment file');
    const profile=Profile.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))),collector=CollectorContextSchema.parse({tenantId,...profile});
    const secret=await readProjectDatabaseSecret(databaseFile),databaseUrl=loadServerConfig({CAMERY_TENANT_ID:tenantId,CAMERY_DATABASE_URL:secret}).databaseUrl;
    Object.freeze(collector.allowedPlatforms);Object.freeze(collector);
    return Object.freeze({tenantId,databaseUrl,collector});
  }catch{throw new Error(`Invalid trend intake ${transport} deployment configuration`);}
}
