import {z} from 'zod';
import {accessId} from '@camery/access';
import {snapshotEnvironment} from '../secret-config.js';
import {loadServerConfig} from '../config.js';
import {readProjectDatabaseSecret,type ProjectDeploymentConfig} from './config.js';
import {assertOutlineAdoptionAuthority} from './outline-adoption-config.js';
export interface ContinuityNativeConfig{readonly tenantId:string;readonly databaseUrl:string;readonly preparationsEnabled:boolean;readonly decisionsEnabled:boolean}
/** Default off. A credential file is deployment authority and never an HTTP parameter. */
export async function readContinuityNativeConfig(env:Record<string,string|undefined>,projects:ProjectDeploymentConfig|null,editorial:{tenantId:string;databaseUrl:string}|null):Promise<ContinuityNativeConfig|null>{
  try{
    const values=snapshotEnvironment(env,['CAMERY_TENANT_ID','CAMERY_CONTINUITY_NATIVE_ENABLED','CAMERY_CONTINUITY_NATIVE_PREPARATIONS_ENABLED','CAMERY_CONTINUITY_NATIVE_DECISIONS_ENABLED','CAMERY_CONTINUITY_NATIVE_DATABASE_URL','CAMERY_CONTINUITY_NATIVE_DATABASE_URL_FILE']);
    if(values['CAMERY_CONTINUITY_NATIVE_DATABASE_URL']!==undefined)throw new Error();const enabled=values['CAMERY_CONTINUITY_NATIVE_ENABLED']??'0';
    if(enabled==='0'){if(values['CAMERY_CONTINUITY_NATIVE_DATABASE_URL_FILE']!==undefined)throw new Error();return null;}if(enabled!=='1')throw new Error();
    const tenantId=accessId.parse(values['CAMERY_TENANT_ID']),prepare=values['CAMERY_CONTINUITY_NATIVE_PREPARATIONS_ENABLED']??'0',decide=values['CAMERY_CONTINUITY_NATIVE_DECISIONS_ENABLED']??'0';if(!['0','1'].includes(prepare)||!['0','1'].includes(decide)||!projects||!editorial||projects.tenantId!==tenantId||editorial.tenantId!==tenantId)throw new Error();
    const file=z.string().min(1).max(4096).refine(value=>!Array.from(value).some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127)).parse(values['CAMERY_CONTINUITY_NATIVE_DATABASE_URL_FILE']);
    const databaseUrl=loadServerConfig({CAMERY_TENANT_ID:tenantId,CAMERY_DATABASE_URL:await readProjectDatabaseSecret(file)}).databaseUrl;
    for(const other of [projects.readerDatabaseUrl,projects.adoptionDatabaseUrl,editorial.databaseUrl])assertOutlineAdoptionAuthority(other,databaseUrl);
    return Object.freeze({tenantId,databaseUrl,preparationsEnabled:prepare==='1',decisionsEnabled:decide==='1'});
  }catch{throw new Error('Invalid continuity native configuration');}
}
