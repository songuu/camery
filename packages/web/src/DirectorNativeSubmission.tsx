import {useNativePlanSubmission,type NativePlanSubmissionAdapter,type NativePlanSubmissionProps} from './NativePlanSubmission.js';
import type {WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {captureDirectorNativePending,readDirectorNativePending,exportDirectorNativePending,captureDirectorCandidate,DIRECTOR_PENDING_BYTES,type DirectorNativePending} from './director-plan-pending.js';
import {DirectorCandidateReview} from './DirectorPlanReview.js';

interface Props extends NativePlanSubmissionProps{onReadFormal:(entry:DirectorNativePending,value:WorkbenchCandidateDetail)=>void;onReadAdoptedVersion:(entry:DirectorNativePending,value:WorkbenchCandidateDetail)=>void}
const adapter:NativePlanSubmissionAdapter<DirectorNativePending>={label:'导演阐述',className:'director-native-submission',fileBytes:DIRECTOR_PENDING_BYTES,capture:captureDirectorNativePending,read:readDirectorNativePending,export:exportDirectorNativePending,title:entry=>entry.context.scene.title,lookup:async(client,entry,signal)=>captureDirectorCandidate(await client.readDirectorPlanPreparation(entry.scope.projectId,entry.command,signal),entry),prepare:async(client,entry)=>captureDirectorCandidate(await client.prepareDirectorPlan(entry.scope.projectId,entry.command),entry)};
/** Original director protocol and transport stay separate from the shared lifetime owner. */
export function useDirectorNativeSubmission(props:Props){return useNativePlanSubmission(props,{...adapter,renderCandidate:(entry,value,controls)=><DirectorCandidateReview entry={entry} value={value} readDisabled={controls.disabled} onReadFormal={()=>props.onReadFormal(entry,value)} onReadAdoptedVersion={()=>props.onReadAdoptedVersion(entry,value)}/>});}
