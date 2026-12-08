import type {ModeCapabilitiesPort,ModeCapabilityScope} from '../projects/model-capabilities.js';
import {generationDigest,GenerationError} from './generation-data.js';
import type {ModePin} from '@camery/model-modes';

/** Preserve previously installed visual modes while giving compilation and catalog reads one combined deployment identity. */
export function mergeGenerationModeCapabilities(original:ModeCapabilitiesPort|undefined,installed:ModeCapabilitiesPort):ModeCapabilitiesPort{
  const key=(pin:ModePin)=>JSON.stringify([pin.id,pin.version,pin.digest]);
  function combined(scope:ModeCapabilityScope){const a=original?.list(scope),b=installed.list(scope),entries=new Map<string,(typeof b.entries)[number]>();for(const row of [...(a?.entries??[]),...b.entries])entries.set(key(row.mode.pin),row);if(entries.size>32)throw new GenerationError('INPUT_LIMIT','combined installed frame mode catalog');return {deploymentDigest:generationDigest({original:a?.deploymentDigest??null,generation:b.deploymentDigest},1024),entries:[...entries.values()].sort((left,right)=>key(left.mode.pin)<key(right.mode.pin)?-1:1)};}
  function provider(scope:ModeCapabilityScope,pin:ModePin){if(installed.list(scope).entries.some(row=>key(row.mode.pin)===key(pin)))return installed;if(original)return original;throw new GenerationError('CONFLICT','original installed frame mode unavailable');}
  const port:ModeCapabilitiesPort={list:combined,resolve(scope,pin){return {...provider(scope,pin).resolve(scope,pin),deploymentDigest:combined(scope).deploymentDigest};},compileFrame(scope,input){const selected=provider(scope,input.mode);if(!selected.compileFrame)throw new GenerationError('CONFLICT','installed frame compiler unavailable');return {...selected.compileFrame(scope,input),deploymentDigest:combined(scope).deploymentDigest};}};
  return Object.freeze(port);
}
