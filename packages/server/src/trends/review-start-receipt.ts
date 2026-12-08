import {AccessError} from '@camery/access';
import {TrendReviewStartReceiptSchema,type TrendReviewStartCommand} from '@camery/ir/trend-review-start';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureTrendReviewPreparation,trendReviewStartDigest} from './review-start-data.js';
import type {TrendReviewRegistration} from './review-task-registry.js';

/** Shared immutable original receipt; historical reads never depend on today's creation profile. */
export function registeredTrendReviewReceipt(scope:{tenantId:string;projectId:string;subjectId:string},registration:Readonly<TrendReviewRegistration>,command:TrendReviewStartCommand){
  if(registration.tenantId!==scope.tenantId||registration.projectId!==scope.projectId||registration.subjectId!==scope.subjectId)throw new AccessError('FORBIDDEN');
  const launch=registration.entry.launch;if(!launch)throw new ProjectApplicationError('CONFLICT','legacy trend registration has no public original command');
  const preparation=captureTrendReviewPreparation(launch.preparation);
  if(trendReviewStartDigest(launch.command)!==trendReviewStartDigest(command))throw new ProjectApplicationError('CONFLICT','immutable trend review original command');
  const body={contractVersion:1,tenantId:registration.tenantId,projectKey:registration.projectId,subjectId:registration.subjectId,taskId:registration.entry.taskId,role:launch.command.role,availableAt:registration.entry.availableAt,registrationDigest:registration.entryDigest,commandDigest:trendReviewStartDigest(launch.command),preparationDigest:preparation.preparationDigest,presetDigest:preparation.preset.digest,sourceDigest:preparation.sourceDigest,source:preparation.source,configHash:preparation.configHash,sourceStatus:'stored_trend_review_intent',dispatch:'not_requested',review:'not_loaded',humanDecision:'pending',registeredAt:'not_recorded'};
  return captureProjectCommand(TrendReviewStartReceiptSchema,{...body,receiptDigest:trendReviewStartDigest(body)},'trend review start',65536);
}
