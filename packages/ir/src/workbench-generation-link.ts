import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftRevisionSchema,WorkbenchDraftHashSchema,WorkbenchDraftKeySchema} from './workbench-author-types.js';
import {ShotFramePromptQuerySchema,ShotFramePromptResultSchema,shotFramePromptMatches} from './shot-frame-prompt.js';
import {ModePinSchema} from './model-mode.js';

export const WORKBENCH_GENERATION_LINK_COMMAND_BYTES=147456,WORKBENCH_GENERATION_LINK_BYTES=2359296;
export const WorkbenchGenerationLinkCommandSchema=z.strictObject({linkId:StableId,draftId:StableId,expectedDraftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,prepareKey:WorkbenchDraftKeySchema,submitKey:WorkbenchDraftKeySchema,query:ShotFramePromptQuerySchema,compiledDigest:WorkbenchDraftHashSchema}).refine(value=>value.prepareKey!==value.submitKey,{message:'Preparation and submission retain distinct original keys'});
export type WorkbenchGenerationLinkCommand=z.infer<typeof WorkbenchGenerationLinkCommandSchema>;
export const WorkbenchGenerationLinkSchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,command:WorkbenchGenerationLinkCommandSchema,commandDigest:WorkbenchDraftHashSchema,compiled:ShotFramePromptResultSchema,createdAt:z.iso.datetime({precision:3}),meaning:z.literal('frozen_frame_generation_intent_only'),preparationState:z.literal('not_requested'),submissionState:z.literal('not_requested')}).refine(value=>value.target.projectId===value.command.query.expectedProjectId&&value.ownerScope.projectId===value.compiled.projectKey&&value.compiled.digest===value.command.compiledDigest&&shotFramePromptMatches(value.command.query,value.compiled),{message:'Whole original author generation intent and compiled input'});
export type WorkbenchGenerationLink=z.infer<typeof WorkbenchGenerationLinkSchema>;
export const WorkbenchGenerationLinkLookupSchema=z.strictObject({draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema});
export const WorkbenchGenerationLinkListSchema=z.strictObject({draftId:StableId,cursor:z.string().min(1).max(4096).optional(),limit:z.coerce.number().int().min(1).max(50).optional()});
// Directory hints omit potentially large release text; the complete mode pin is retained in the immutable full record.
export const WorkbenchGenerationLinkHeaderSchema=z.strictObject({linkId:StableId,draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema,bodyDigest:WorkbenchDraftHashSchema,compiledDigest:WorkbenchDraftHashSchema,createdAt:z.iso.datetime({precision:3}),mode:ModePinSchema.pick({id:true,digest:true})});
export type WorkbenchGenerationLinkHeader=z.infer<typeof WorkbenchGenerationLinkHeaderSchema>;
export const WorkbenchGenerationLinkPageSchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,draftId:StableId,items:z.array(WorkbenchGenerationLinkHeaderSchema).max(50),nextCursor:z.string().min(1).max(4096).nullable()});
export const WorkbenchGenerationLinkResultSchema=z.discriminatedUnion('state',[
  z.strictObject({contractVersion:z.literal(1),state:z.literal('unresolved'),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema}),
  z.strictObject({contractVersion:z.literal(1),state:z.literal('registered'),link:WorkbenchGenerationLinkSchema})
]);
