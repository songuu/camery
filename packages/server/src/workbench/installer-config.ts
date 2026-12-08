import {z} from 'zod';
import {DatabaseUrlSchema} from '../config.js';
import {snapshotEnvironment} from '../secret-config.js';
import {readProjectDatabaseSecret} from '../projects/config.js';
import {WorkbenchDraftError} from './draft-data.js';

const fields=['CAMERY_WORKBENCH_INSTALLER_DATABASE_URL_FILE','CAMERY_WORKBENCH_INSTALLER_DATABASE_URL'] as const;
// oxlint-disable-next-line eslint/no-control-regex -- A deployment-owned secret path is data, never terminal control text.
const SecretPathSchema=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
/** Schema installation uses its own explicit secret; ordinary API/reader/adopter credentials are never a fallback. */
export async function readWorkbenchInstallerConfig(environment:Record<string,string|undefined>):Promise<Readonly<{databaseUrl:string}>>{
  try{
    const captured=snapshotEnvironment(environment,fields);if(captured['CAMERY_WORKBENCH_INSTALLER_DATABASE_URL']!==undefined)throw new Error();
    const file=SecretPathSchema.parse(captured['CAMERY_WORKBENCH_INSTALLER_DATABASE_URL_FILE']);
    return Object.freeze({databaseUrl:DatabaseUrlSchema.parse(await readProjectDatabaseSecret(file))});
  }catch{throw new WorkbenchDraftError('INVALID_INPUT','workbench installer configuration');}
}
