import {open} from 'node:fs/promises';
import {z} from 'zod';
import {snapshotEnvironment} from './secret-config.js';
import {SCREENPLAY_PRODUCTION_BYTES,captureScreenplayProductionIntent} from './screenplay-production-contracts.js';
import type {ScreenplayProductionIntent} from './screenplay-production-contracts.js';

// oxlint-disable-next-line eslint/no-control-regex -- Deployment file paths cannot contain controls.
const Path=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
export interface ScreenplayProductionDeployment{readonly seed:Readonly<ScreenplayProductionIntent>|null}
/** Default off. An optional seed file joins already persisted batches; enabling discovery never invents a new intent. */
export async function readScreenplayProductionConfig(env:Record<string,string|undefined>):Promise<Readonly<ScreenplayProductionDeployment>|null>{
  try{
    const values=snapshotEnvironment(env,['CAMERY_SCREENPLAY_PRODUCER_ENABLED','CAMERY_SCREENPLAY_PRODUCER_INTENT_FILE']),enabled=values['CAMERY_SCREENPLAY_PRODUCER_ENABLED']??'0',file=values['CAMERY_SCREENPLAY_PRODUCER_INTENT_FILE'];
    if(!['0','1'].includes(enabled))throw new Error();if(enabled==='0'){if(file!==undefined)throw new Error();return null;}
    if(file===undefined)return Object.freeze({seed:null});
    const handle=await open(Path.parse(file),'r');let bytes:Buffer;
    try{
      if(!(await handle.stat()).isFile())throw new Error();const chunks:Buffer[]=[];
      for await(const chunk of handle.createReadStream({start:0,end:SCREENPLAY_PRODUCTION_BYTES,autoClose:false}))chunks.push(chunk as Buffer);
      bytes=Buffer.concat(chunks);if(bytes.length>SCREENPLAY_PRODUCTION_BYTES)throw new Error();
    }finally{await handle.close();}
    return Object.freeze({seed:captureScreenplayProductionIntent(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))});
  }catch{throw new Error('Invalid screenplay production configuration');}
}
