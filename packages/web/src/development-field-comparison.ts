import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {FOUNDATION_BYTES,EPISODE_BYTES,type FoundationOutput,type EpisodeOutput} from '@camery/script/contracts';
import {compareLoadedJsonFields,type CandidateFieldComparison} from './shared-candidate-field-diff.js';

export type DevelopmentComparisonOutput=FoundationOutput|EpisodeOutput;
export type DevelopmentFieldPair=
  |{status:'loaded';before:DevelopmentComparisonOutput;after:DevelopmentComparisonOutput;fields:CandidateFieldComparison}
  |{status:'unavailable';reason:'limit'|'invalid'};

/** Capture the edited values without turning incomplete local inputs into approved stage output. */
export function compareDevelopmentFields(stage:'foundation'|'episodes',before:DevelopmentComparisonOutput,after:DevelopmentComparisonOutput):DevelopmentFieldPair{
  const bytes=stage==='foundation'?FOUNDATION_BYTES:EPISODE_BYTES;
  try{
    const left=snapshotJson(before,bytes),right=snapshotJson(after,bytes);
    if(left===null||typeof left!=='object'||Array.isArray(left)||right===null||typeof right!=='object'||Array.isArray(right))return {status:'unavailable',reason:'invalid'};
    return {status:'loaded',before:left,after:right,fields:compareLoadedJsonFields({present:true,value:left},{present:true,value:right},bytes*2+4096)};
  }catch(problem){return {status:'unavailable',reason:problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'limit':'invalid'};}
}
