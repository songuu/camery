import {z} from 'zod';
import {Id,Integer,Text} from '../contracts.js';
import {RuleThresholdsSchema} from '../outline/contracts.js';
export const QUALITY_POLICY_BYTES=262144;
export const ANTIPATTERN_IDS=['slow-opening','unrealized-reward','repeated-plot','unearned-rescue','unearned-advantage','weakened-opponent','costless-protagonist','closed-episode','decorative-genre','unfilmable-prose','empty-dialogue','overlong-scene','repeated-cliffhanger'] as const;
export const AntiPatternSchema=z.strictObject({id:z.enum(ANTIPATTERN_IDS),label:Text(120),enabled:z.boolean(),recognition:Text(1500),remedy:Text(1500),severity:z.enum(['minor','major'])});
export type AntiPattern=z.infer<typeof AntiPatternSchema>;
export const QualityPolicySchema=z.strictObject({version:z.literal(1),id:Id,revision:Integer.min(1),label:Text(120),source:z.literal('camery-original'),guidanceStatus:z.literal('unvalidated'),thresholds:RuleThresholdsSchema,
  cliches:z.array(z.strictObject({id:Id,tier:z.union([z.literal(1),z.literal(2),z.literal(3)]),label:Text(120),literal:Text(200),mode:z.enum(['exact','ascii_insensitive']),recognition:Text(1500),remedy:Text(1500)})).max(256),
  scoring:z.strictObject({base:Integer.max(100),tier1Penalty:Integer.max(100),tier2Penalty:Integer.max(100),tier3PerEpisodeLimit:Integer.max(100)}),
  naming:z.strictObject({blacklistedNames:z.array(Text(120)).max(1024),blacklistedSurnames:z.array(Text(20)).max(1024),blacklistedCharacters:z.array(Text(4)).max(1024),surnamePrefixes:z.array(Text(20)).max(1024),distinctPrincipalSurnames:z.boolean()}),
  antipatterns:z.array(AntiPatternSchema).length(13),
});
export type QualityPolicy=z.infer<typeof QualityPolicySchema>;
