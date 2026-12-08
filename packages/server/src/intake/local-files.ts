import {open} from 'node:fs/promises';
import {z} from 'zod';
import {IntakeError} from './contracts.js';

// oxlint-disable-next-line eslint/no-control-regex -- File paths are trusted invocation data, never shell commands.
export const IntakeFilePathSchema=z.string().min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]+$(?![\s\S])/);
/** Bound actual reads as well as stat; a file growing after open cannot become a silently truncated batch. */
export async function readTrendIntakeFileBytes(file:string,maxBytes:number,operation:string):Promise<Buffer>{
  if(!IntakeFilePathSchema.safeParse(file).success||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw new IntakeError('INVALID_FILE',operation);
  try{
    const handle=await open(file,'r');
    try{
      const stat=await handle.stat();if(!stat.isFile())throw new IntakeError('INVALID_FILE',operation);
      if(stat.size>maxBytes)throw new IntakeError('INPUT_LIMIT',operation);
      const pieces:Buffer[]=[];
      for await(const piece of handle.createReadStream({start:0,end:maxBytes,autoClose:false}))pieces.push(piece as Buffer);
      const bytes=Buffer.concat(pieces);if(bytes.length>maxBytes)throw new IntakeError('INPUT_LIMIT',operation);
      return bytes;
    }finally{await handle.close();}
  }catch(problem){if(problem instanceof IntakeError)throw problem;throw new IntakeError('INVALID_FILE',operation);}
}
