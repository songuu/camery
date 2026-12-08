import {AccessError} from '@camery/access';
import {ComplianceError} from '@camery/compliance';
import {QualityError} from '@camery/script/quality';
import {ScreenplayError} from '@camery/script/screenplay';
import {OutlineError} from '@camery/script/outline/contracts';
import type {z} from 'zod';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';

/** Keep repository diagnostics private and preserve the existing controlled transport errors. */
export async function editorialResponse<S extends z.ZodType>(schema:S,read:()=>unknown):Promise<z.infer<S>>{
  try{return captureProjectCommand(schema,await read(),'editorial reader response',983040);}
  catch(error){
    if(error instanceof AccessError||error instanceof ProjectApplicationError)throw error;
    if(error instanceof QualityError||error instanceof ComplianceError||error instanceof ScreenplayError||error instanceof OutlineError){if(error.code==='FORBIDDEN')throw new AccessError('FORBIDDEN');const code=error.code;throw new ProjectApplicationError(code==='NOT_FOUND'?'NOT_FOUND':code==='INVALID_INPUT'||code==='INVALID_REFERENCE'?'INVALID_INPUT':code==='INPUT_LIMIT'?'INPUT_LIMIT':code==='CONFLICT'||code==='INCOMPLETE'?'CONFLICT':'STORAGE_FAILED','editorial repository');}
    throw new ProjectApplicationError('STORAGE_FAILED','editorial reader operation');
  }
}
