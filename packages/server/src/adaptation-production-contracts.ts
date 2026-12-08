import {z} from 'zod';
import {Pin} from '@camery/methods';
import {Hash,Id,Integer} from '@camery/script/contracts';
import {EpisodeExecutionSchema} from '@camery/script/node';
import {outlineExecution} from '@camery/script/outline/node';
import {ExecutionSchema,executionForChunks} from '@camery/bible/node';
import {AdaptationProductionChunkLimitsSchema} from '@camery/ir/adaptation-production-start';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';

export const ADAPTATION_PRODUCTION_BYTES=32768;
export const AdaptationProductionKeySchema=z.strictObject({tenantId:Id,projectId:Id,productionId:Id});
/** The entire imported document is selected. Excerpts and a moving latest revision are not production inputs. */
const AdaptationProductionIntentV1Schema=AdaptationProductionKeySchema.extend({
  version:z.literal(1),authorId:Id,
  source:z.strictObject({documentId:Id,kind:z.enum(['novel','script']),expectedRevision:Integer.min(1),expectedSourceDigest:Hash}),
  bible:z.strictObject({method:Pin.refine(value=>value.id==='story-bible-extract'),execution:ExecutionSchema,
    chunkLimits:AdaptationProductionChunkLimitsSchema}),
  outline:z.strictObject({briefId:Id,expectedRevision:Integer.min(1),expectedBriefDigest:Hash,execution:EpisodeExecutionSchema}),
});
const AdaptationProductionIntentV2Schema=AdaptationProductionIntentV1Schema.extend({version:z.literal(2),launch:z.strictObject({expectedPreparationDigest:Hash})});
export const AdaptationProductionIntentSchema=z.discriminatedUnion('version',[AdaptationProductionIntentV1Schema,AdaptationProductionIntentV2Schema]);
export type AdaptationProductionKey=z.infer<typeof AdaptationProductionKeySchema>;
export type AdaptationProductionIntent=z.infer<typeof AdaptationProductionIntentSchema>;
export const adaptationProductionDigest=(input:unknown)=>projectCommandDigest(input,ADAPTATION_PRODUCTION_BYTES);
export function captureAdaptationProductionIntent(input:unknown):Readonly<AdaptationProductionIntent>{
  const intent=captureProjectCommand(AdaptationProductionIntentSchema,input,'adaptation production intent',ADAPTATION_PRODUCTION_BYTES);
  // Actual chunk-count reservations remain the original Bible store's responsibility when it captures the whole source.
  return captureProjectCommand(AdaptationProductionIntentSchema,{...intent,
    bible:{...intent.bible,execution:executionForChunks(intent.bible.execution,1)},
    outline:{...intent.outline,execution:outlineExecution(intent.outline.execution)},
  },'canonical adaptation production intent',ADAPTATION_PRODUCTION_BYTES);
}
/** A changed author, model, brief, source head or polling attempt must not mint substitute paid runs. */
export function adaptationProductionIdentity(intent:AdaptationProductionIntent){
  const scope={tenantId:intent.tenantId,projectId:intent.projectId,productionId:intent.productionId};
  return Object.freeze({bibleRunId:'production-bible-'+adaptationProductionDigest({...scope,stage:'bible'}),
    outlineRunId:'production-outline-'+adaptationProductionDigest({...scope,stage:'outline'})});
}
