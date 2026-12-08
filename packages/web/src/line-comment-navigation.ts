import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {LineCommentSourceQuerySchema} from '@camery/ir/line-comments-http';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

export const LineCommentNavigationReferenceSchema=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,source:LineCommentSourceQuerySchema,sourceStatus:z.literal('observed_formal_line')});
export type LineCommentNavigationReference=z.infer<typeof LineCommentNavigationReferenceSchema>;
export interface LineCommentNavigation{readonly reference:LineCommentNavigationReference;readonly sequence:number}
export function captureLineCommentNavigationReference(input:unknown):LineCommentNavigationReference{
  try{const value=LineCommentNavigationReferenceSchema.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
