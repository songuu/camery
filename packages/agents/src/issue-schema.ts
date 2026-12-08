import { z } from 'zod';

// Browser-safe pure Zod contract for agent issues: no Node crypto, durable, model-modes, or pg dependencies.
// oxlint-disable-next-line eslint/no-control-regex -- Reject control characters at this input boundary.
const identity = z.string().min(1).max(200).refine(value => value.trim() === value && !/[\x00-\x1f\x7f]/.test(value));
const text = z.string().min(1).max(8000).refine(value => value.trim().length > 0);
const Scope = z.strictObject({ tenantId: identity, projectId: identity });

export const AgentIssueSchema = z.strictObject({
  issueId: identity,
  taskId: identity,
  scope: Scope,
  objectId: identity,
  path: z.string().max(1000).refine(value => (value === '' || value.startsWith('/')) && !/~(?![01])/u.test(value)),
  severity: z.enum(['minor', 'major', 'critical']),
  problem: text,
  audienceImpact: text,
  suggestion: text,
  ripple: z.array(text).max(100),
  evidenceScope: z.enum(['text', 'media']),
});
export type AgentIssue = z.infer<typeof AgentIssueSchema>;
