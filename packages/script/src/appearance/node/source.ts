import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {digest,freeze} from '@camery/methods';
import {AppearanceRecognitionSourceSchema,AppearanceRecognitionContextSchema,APPEARANCE_RECOGNITION_CONTEXT_BYTES,APPEARANCE_RECOGNITION_SOURCE_BYTES,AppearanceRecognitionError,type AppearanceRecognitionSource} from '@camery/ir/appearance-recognition';

export function captureAppearance<S extends z.ZodType>(schema:S,input:unknown,context:string,maximumBytes:number):z.infer<S>{
  try{return freeze(schema.parse(snapshotJson(input,maximumBytes,131072))) as z.infer<S>;}
  catch(problem){throw new AppearanceRecognitionError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT',context);}
}
/** Integrity capture only. A supplied/imported hash never establishes actual native source authority. */
export function captureAppearanceRecognitionSource(input:unknown):AppearanceRecognitionSource{
  const source=captureAppearance(AppearanceRecognitionSourceSchema,input,'complete original source',APPEARANCE_RECOGNITION_SOURCE_BYTES),{digest:expected,...body}=source,c=source.command,context=source.context;
  captureAppearance(AppearanceRecognitionContextSchema,context,'complete original context',APPEARANCE_RECOGNITION_CONTEXT_BYTES);
  if(digest(body)!==expected||digest(context)!==source.contextDigest||c.expectedProjectId!==context.projectId||c.expectedPackageId!==context.packageId||c.expectedSnapshotRevision!==context.snapshotRevision||c.episodeId!==context.episode.id||c.characterId!==context.character.id||digest(c.sceneRange)!==digest(context.sceneRange))throw new AppearanceRecognitionError('CONFLICT','original source body and target');return source;
}
