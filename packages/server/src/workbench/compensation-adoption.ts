import {VersioningError} from '@camery/versioning';
import {VersionPersistenceError} from '@camery/versioning/node';
import type {VersionAdoptionGuard} from '@camery/versioning/node';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {CandidateIntentSchema,ProjectApplicationError,type CandidateIntent} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {assertCompensationCandidateConditions} from './compensation-conditions.js';

/** Runs only inside the original adoption transaction and keeps its native project write lock until the formal decision commits. */
export function createCompensationAdoptionGuard(versions:ProjectApplicationOptions['versions'],input:CandidateIntent):VersionAdoptionGuard{
  const intent=captureProjectCommand(CandidateIntentSchema,input,'compensation original candidate source',1048576),origin=intent.source.kind==='manual'?intent.source.compensation:undefined,read=versions.readForUpdateInTransaction;
  return async client=>{
    if(!origin||!intent.request||!read)throw new VersionPersistenceError('ADOPTION_SOURCE_COMPENSATION_UNAVAILABLE','compensation owned transaction reader/source unavailable',intent.target.projectId);
    let stored;
    try{stored=await read.call(versions,client,intent.target);}catch{throw new VersionPersistenceError('ADOPTION_SOURCE_COMPENSATION_UNAVAILABLE','compensation native source read failed',intent.target.projectId);}
    if(!stored)throw new VersionPersistenceError('ADOPTION_SOURCE_MISSING','compensation native project missing',intent.target.projectId);
    const native=stored.state.changes.find(row=>row.request.id===intent.changeId);
    if(!native||!jsonEqual(native.request,intent.request))throw new VersionPersistenceError('ADOPTION_SOURCE_CHANGED','compensation original native candidate differs',intent.target.projectId);
    // A concurrent adoption may have committed after the store's early status peek; its irreversible receipt still belongs to the original decision flow.
    if(native.status==='adopted')return;
    try{assertCompensationCandidateConditions(stored,origin,intent.request);}
    catch(problem){throw new VersionPersistenceError(problem instanceof VersioningError||problem instanceof ProjectApplicationError?'ADOPTION_SOURCE_CHANGED':'ADOPTION_SOURCE_COMPENSATION_UNAVAILABLE','compensation current fields, history, versions or locks refused',intent.target.projectId);}
  };
}
