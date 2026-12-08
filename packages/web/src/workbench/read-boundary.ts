import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';

/** Native workbench records can contain a complete 65,536-pin read-set, beyond the outline protocol's smaller array boundary. */
export function boundedWorkbenchRead<S extends z.ZodType>(schema:S,bytes:number){return z.unknown().transform((input,context)=>{try{return snapshotJson(input,bytes,65536);}catch{context.addIssue({code:'custom',message:'Complete workbench response boundary'});return z.NEVER;}}).pipe(schema);}
