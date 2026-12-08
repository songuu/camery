import {z} from 'zod';
import {WorkbenchAgentTaskCapabilitiesSchema} from '@camery/ir/workbench-agent-task';
const Key=WorkbenchAgentTaskCapabilitiesSchema.shape.projectKey;
export const WorkbenchAgentLocalScopeSchema=z.strictObject({tenantId:Key,userId:Key,projectId:Key});
export type WorkbenchAgentLocalScope=z.infer<typeof WorkbenchAgentLocalScopeSchema>;
export function workbenchAgentScopeKey(scope:WorkbenchAgentLocalScope){return JSON.stringify([scope.tenantId,scope.userId,scope.projectId]);}
