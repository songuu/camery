import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {SharedCandidateValueReferenceSchema} from './shared-candidates';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),cycle=z.union([z.literal(1),z.literal(2)]);
const status=z.enum(['blocked','awaiting_story','awaiting_continuity','awaiting_production','awaiting_resolution','revision_required','reviewed_candidate','needs_human']);
const outcome=z.enum(['revision_required','reviewed_candidate','needs_human']);
export const EditorialCycleResolutionSchema=z.strictObject({sourceDigest:hash,gateDigest:hash,stageDigests:z.array(hash).length(3),openGateWaivable:count.max(65536),openStageIssues:z.array(count.max(2097152)).length(3),waiverDigest:hash.nullable()});
export const EditorialResolutionQuerySchema=z.strictObject({kind:z.literal('quality'),runId:IntakeIdSchema,expectedReportDigest:hash,cycle});
export type EditorialResolutionQuery=z.infer<typeof EditorialResolutionQuerySchema>;
export const EditorialResolutionContextSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,kind:z.literal('quality'),runId:IntakeIdSchema,runDigest:hash,reportDigest:hash,cycle,sourceDigest:hash,stateDigest:hash,status,latestCycle:cycle,nonWaivable:count.max(65536),stages:z.array(z.strictObject({phase:z.enum(['story','continuity','production']),expectedBatches:count.min(1).max(8192),completedBatches:count.max(8192),issueCount:count.max(2097152),digest:hash})).max(3),resolution:EditorialCycleResolutionSchema.nullable(),resolved:z.boolean(),projectedStatus:outcome.nullable(),canResolve:z.boolean(),reason:z.enum(['available','writes_disabled','role_read_only','writer_not_configured','incomplete_stages','closed_cycle','source_changed'])})
  .refine(value=>{
    const phases=['story','continuity','production'];
    if(value.stages.some((stage,index)=>stage.phase!==phases[index]||stage.completedBatches!==stage.expectedBatches))return false;
    if(value.canResolve!==(value.reason==='available')||value.resolved&&value.resolution===null)return false;
    if(value.canResolve&&(value.status!=='awaiting_resolution'||value.cycle!==value.latestCycle||value.resolved))return false;
    if(!value.resolution)return value.stages.length<3&&value.projectedStatus===null&&!value.canResolve;
    const resolution=value.resolution,pending=value.nonWaivable+resolution.openGateWaivable+resolution.openStageIssues.reduce((sum,item)=>sum+item,0);
    return value.stages.length===3&&resolution.sourceDigest===value.sourceDigest&&resolution.stageDigests.every((digest,index)=>digest===value.stages[index]!.digest)&&resolution.openStageIssues.every((open,index)=>open<=value.stages[index]!.issueCount)&&value.projectedStatus===(pending===0?'reviewed_candidate':value.cycle===1?'revision_required':'needs_human');
  },{message:'Cycle context must retain actual ordered coverage and its resulting projection'});
export type EditorialResolutionContext=z.infer<typeof EditorialResolutionContextSchema>;
/** Freeze actual control state AND the reason set: saving a reason does not change the control state's digest. */
export const EditorialResolveCommandSchema=z.strictObject({kind:z.literal('quality'),runId:IntakeIdSchema,cycle,expectedRunDigest:hash,expectedSourceDigest:hash,expectedStateDigest:hash,expectedWaiverDigest:hash.nullable()});
export type EditorialResolveCommand=z.infer<typeof EditorialResolveCommandSchema>;
export const EditorialResolveReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,kind:z.literal('quality'),runId:IntakeIdSchema,runDigest:hash,cycle,sourceDigest:hash,expectedStateDigest:hash,expectedWaiverDigest:hash.nullable(),stateDigest:hash,status:outcome,resolution:EditorialCycleResolutionSchema,control:z.strictObject({sequence:count.min(1).max(9),actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),digest:hash,requestDigest:hash}),record:SharedCandidateValueReferenceSchema,question:SharedCandidateValueReferenceSchema.nullable(),sourceStatus:z.literal('historical_integrity'),nativeAdopted:z.literal(false),mediaQualityVerified:z.literal(false)})
  .refine(value=>value.resolution.sourceDigest===value.sourceDigest&&value.resolution.waiverDigest===value.expectedWaiverDigest&&(value.status!=='revision_required'||value.cycle===1)&&(value.status!=='needs_human'||value.cycle===2)&&(value.question!==null)===(value.status==='needs_human'),{message:'Cycle resolution must retain the exact original source, reason set and cycle outcome'});
export type EditorialResolveReceipt=z.infer<typeof EditorialResolveReceiptSchema>;
