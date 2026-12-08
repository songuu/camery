import type {z} from 'zod';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {editorialResponse} from '../editorial/response.js';
import {IntakeError} from '../intake/contracts.js';
import {TrendsError} from './contracts.js';

/** Shared bounded transport, retaining the established controlled errors for both stored readers. */
export function trendReaderResponse<S extends z.ZodType>(schema:S,read:()=>unknown){return editorialResponse(schema,async()=>{
  try{return await read();}catch(error){
    if(error instanceof TrendsError)throw new ProjectApplicationError(error.code==='NOT_FOUND'||error.code==='SCHEDULE_NOT_FOUND'?'NOT_FOUND':error.code==='INVALID_INPUT'?'INVALID_INPUT':error.code==='SOURCE_LIMIT'?'INPUT_LIMIT':error.code==='CONFIG_CONFLICT'||error.code==='SOURCE_CHANGED'||error.code==='RUN_NOT_COMPLETE'?'CONFLICT':'STORAGE_FAILED','trend data repository');
    if(error instanceof IntakeError)throw new ProjectApplicationError(error.code==='INPUT_LIMIT'?'INPUT_LIMIT':error.code==='INVALID_INPUT'?'INVALID_INPUT':'STORAGE_FAILED','trend observation data');throw error;
  }
});}
