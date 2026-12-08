import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';

export const PROJECT_INITIALIZATION_PLAN_FILE_BYTES=8192;
const text=(max:number)=>z.string().min(1).max(max).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const ProjectInitializationScopeSchema=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type ProjectInitializationScope=z.infer<typeof ProjectInitializationScopeSchema>;
export const ProjectInitializationPlanProjectSchema=z.strictObject({initializationId:IntakeIdSchema,title:text(120),scopeLabel:text(200),episodeCount:z.int().min(1).max(100)});
/** An editable setup proposal only; the trusted installer must read and bind actual registered identities anew. */
export const ProjectInitializationPlanSchema=z.strictObject({schema:z.literal('camery.project-initialization-plan/v1'),scope:ProjectInitializationScopeSchema,project:ProjectInitializationPlanProjectSchema});
export type ProjectInitializationPlan=z.infer<typeof ProjectInitializationPlanSchema>;
