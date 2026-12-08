import {z} from 'zod';
import {StableId} from './schema';
import {StoryboardWorkbenchQuerySchema} from './storyboard-workbench.js';
import {ShotRevisionEditSchema} from './shot-revision.js';
import {WorkbenchAgentOriginSchema,WorkbenchAgentTaskIdSchema} from './workbench-agent-provenance.js';
import {WorkbenchAgentCommentContextSchema} from './workbench-agent-comment.js';

export const WORKBENCH_AGENT_TASK_BYTES=65536;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),revision=z.int().min(1).max(Number.MAX_SAFE_INTEGER);
export const WorkbenchAgentInstructionSchema=z.string().min(1).max(16000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
/** Retain this complete original command across unknown responses, including its schedule time. No grant, author, model or budget comes from this body. */
export const WorkbenchAgentStartCommandSchema=z.strictObject({applicationId:Key,availableAt:z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))),instruction:WorkbenchAgentInstructionSchema,query:StoryboardWorkbenchQuerySchema,projectionDigest:Hash,shots:z.array(ShotRevisionEditSchema.shape.shot).min(1).max(8),comment:WorkbenchAgentCommentContextSchema.optional()}).refine(value=>new Set(value.shots.map(row=>row.id)).size===value.shots.length);
export type WorkbenchAgentStartCommand=z.infer<typeof WorkbenchAgentStartCommandSchema>;
export const WorkbenchAgentTaskAddressSchema=z.strictObject({applicationId:Key});
export const WorkbenchAgentTaskCapabilitiesSchema=z.strictObject({version:z.literal(1),projectKey:Key,enabled:z.boolean(),canStart:z.boolean(),maxShots:z.literal(8),formalDecision:z.literal('human_candidate_flow')});
export const WorkbenchAgentSubmissionSchema=z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('unresolved'),applicationId:Key}),
  z.strictObject({state:z.literal('observed'),candidateId:StableId,applicationId:Key,author:z.strictObject({kind:z.literal('agent_run'),id:StableId,key:Key}),workbenchAgent:WorkbenchAgentOriginSchema,statusAtRead:z.enum(['prepared','candidate','adopted','rejected','conflicted','unchanged']),snapshotRevisionAtRead:revision,writeVersionAtRead:revision}),
]);
export const WorkbenchAgentCandidateClaimSchema=z.enum(['not_claimed','matched','unconfirmed','mismatched']);
export const WorkbenchAgentTaskReceiptSchema=z.strictObject({version:z.literal(1),projectKey:Key,subjectId:Key,taskId:WorkbenchAgentTaskIdSchema,command:WorkbenchAgentStartCommandSchema,commandDigest:Hash,grantDigest:Hash,
  task:z.strictObject({status:z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled']),attempts:z.int().nonnegative().max(100),availableAt:z.iso.datetime({precision:3}).nullable()}),
  report:z.strictObject({state:z.enum(['candidate','blocked']),reason:z.string().regex(/^[A-Z_]{1,64}$/).nullable(),summary:z.string().max(4000).nullable(),limitations:z.string().max(2000).nullable(),candidateClaim:WorkbenchAgentCandidateClaimSchema}).nullable(),
  submission:WorkbenchAgentSubmissionSchema,observation:z.literal('snapshot_at_read'),formalDecision:z.literal('human_candidate_flow'),
});
export type WorkbenchAgentTaskReceipt=z.infer<typeof WorkbenchAgentTaskReceiptSchema>;
