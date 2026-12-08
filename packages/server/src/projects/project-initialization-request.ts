import {z} from 'zod';
import {ProjectInitializationPlanSchema,PROJECT_INITIALIZATION_PLAN_FILE_BYTES} from '@camery/ir/project-initialization-plan';
import {captureProjectCommand} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {ProjectInitializationScopeSchema,ProjectInitializationCommandSchema,ProjectInitializationBindingSchema,initializationDigest,type ProjectInitializationBinding} from './project-initialization-contracts.js';

export const PROJECT_INITIALIZATION_FILE_BYTES=32768;
export {ProjectInitializationPlanSchema};
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const RequestSchema=z.strictObject({schema:z.literal('camery.project-initialization-request/v1'),scope:ProjectInitializationScopeSchema,command:ProjectInitializationCommandSchema,binding:ProjectInitializationBindingSchema,commandDigest:hash,requestDigest:hash});
export type ProjectInitializationPlan=z.infer<typeof ProjectInitializationPlanSchema>;
export type ProjectInitializationRequest=z.infer<typeof RequestSchema>;
export function captureInitializationPlan(input:unknown):ProjectInitializationPlan{return captureProjectCommand(ProjectInitializationPlanSchema,input,'project initialization plan',PROJECT_INITIALIZATION_PLAN_FILE_BYTES);}
/** A file's hashes preserve the original command. Installation authority still comes from the explicit trusted host. */
export function captureInitializationRequest(input:unknown):ProjectInitializationRequest{
  const request=captureProjectCommand(RequestSchema,input,'project initialization request file',PROJECT_INITIALIZATION_FILE_BYTES),{requestDigest,...body}=request,{bindingDigest,...binding}=request.binding;
  if(request.scope.tenantId!==binding.tenantId||request.scope.projectKey!==binding.projectKey||request.scope.subjectId!==binding.subjectId||request.command.expectedBindingDigest!==bindingDigest||initializationDigest(binding)!==bindingDigest||initializationDigest(request.command)!==request.commandDigest||initializationDigest(body)!==requestDigest)throw new ProjectApplicationError('CONFLICT','project initialization request file binding');
  return request;
}
export function prepareInitializationRequest(input:ProjectInitializationPlan,source:ProjectInitializationBinding):ProjectInitializationRequest{
  const plan=captureInitializationPlan(input),binding=ProjectInitializationBindingSchema.parse(source),command=ProjectInitializationCommandSchema.parse({...plan.project,expectedBindingDigest:binding.bindingDigest}),body={schema:'camery.project-initialization-request/v1' as const,scope:plan.scope,command,binding,commandDigest:initializationDigest(command)};
  return captureInitializationRequest({...body,requestDigest:initializationDigest(body)});
}
