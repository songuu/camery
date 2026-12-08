import {stepIdempotencyKey} from '@camery/durable';
import {captureAppearanceRecognizedCandidate,type AppearanceRecognizedCandidate} from '@camery/script/appearance/node';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {AppearanceRecognitionKeySchema,appearanceRecognitionTaskId,type AppearanceRecognitionRecord,type AppearanceRecognitionKey} from './appearance-recognition-record.js';
import {AppearanceRecognitionTaskReferenceSchema,type AppearanceRecognitionTaskReference} from '@camery/ir/appearance-recognition-run';

export const APPEARANCE_RECOGNITION_RESULT_BYTES=2_097_152;
export const APPEARANCE_RECOGNITION_PERSIST_STEP='appearance.persist-result';
export const appearanceRecognitionResultDigest=(input:unknown)=>projectCommandDigest(input,APPEARANCE_RECOGNITION_RESULT_BYTES,'appearance recognition result');
export function appearanceRecognitionReferenceKey(input:unknown):AppearanceRecognitionKey{const ref=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,input,'appearance recognition execution reference',8192);return captureProjectCommand(AppearanceRecognitionKeySchema,{tenantId:ref.tenantId,projectKey:ref.projectKey,runId:ref.runId,subjectId:ref.subjectId,authorId:ref.authorId,target:{tenantId:ref.nativeTenantId,projectId:ref.nativeProjectId}},'appearance recognition execution owner',4096);}
export const appearanceRecognitionCallId=(key:AppearanceRecognitionKey)=>stepIdempotencyKey({tenantId:key.tenantId,taskId:appearanceRecognitionTaskId(key)},'agent.0.decision');
export function captureAppearanceRecognitionResult(record:AppearanceRecognitionRecord,input:unknown):AppearanceRecognizedCandidate{
  try{
    const candidate=captureAppearanceRecognizedCandidate(record.run.source,input),model=candidate.model,execution=record.run.profile.execution,key=record.run.key;
    if(model.callId!==appearanceRecognitionCallId(key)||model.tenantId!==key.tenantId||model.connectionId!==execution.connectionId||model.modeDigest!==execution.modeDigest||model.modelIdentity!==execution.modelIdentity||model.evidence!==execution.evidence||appearanceRecognitionResultDigest(candidate.method)!==appearanceRecognitionResultDigest(record.run.method)||model.inputDigest!==record.run.inputDigest)throw new Error();return candidate;
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition original result and model profile');}
}
export function appearanceRecognitionResultReference(reference:AppearanceRecognitionTaskReference,candidate:AppearanceRecognizedCandidate){return {runDigest:reference.runDigest,sourceDigest:candidate.source.digest,generatedDigest:candidate.digest};}
