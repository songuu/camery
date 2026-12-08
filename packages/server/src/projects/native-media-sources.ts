import {Asset,Segment} from '@camery/ir';
import type {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {StoredVersionState} from '@camery/versioning/node';
import {ProjectApplicationError} from './intent-contracts.js';

export const nativeMediaPinKey=(row:{id:string;version:number})=>row.id+'/'+row.version;
/** Resolve exact declarations from retained history; a current version never substitutes for an absent old body. */
export function resolveNativeMediaSources(stored:StoredVersionState,head:StoryboardPackageV09,segmentPins:ReadonlySet<string>,assetPins:ReadonlySet<string>,complete=true){
  const segments=new Map<string,ReturnType<typeof Segment.parse>>(),assets=new Map<string,ReturnType<typeof Asset.parse>>();
  const remember=<T extends {id:string;version:number}>(map:Map<string,T>,value:T)=>{const identity=nativeMediaPinKey(value),before=map.get(identity);if(before&&!jsonEqual(before,value))throw new ProjectApplicationError('STORAGE_FAILED','contradictory exact native media source');map.set(identity,value);};
  for(const row of stored.state.revisions)if(row.value&&row.snapshot_revision<=head.revision.number){const pin=row.object_id+'/'+row.version;if(row.collection==='segments'&&segmentPins.has(pin)){const value=Segment.parse(row.value);if(nativeMediaPinKey(value)!==pin)throw new ProjectApplicationError('STORAGE_FAILED','exact segment history binding');remember(segments,value);}if(row.collection==='assets'&&assetPins.has(pin)){const value=Asset.parse(row.value);if(nativeMediaPinKey(value)!==pin)throw new ProjectApplicationError('STORAGE_FAILED','exact asset history binding');remember(assets,value);}}
  for(const value of head.segments)if(segmentPins.has(nativeMediaPinKey(value)))remember(segments,value);for(const value of head.assets)if(assetPins.has(nativeMediaPinKey(value)))remember(assets,value);
  if(complete&&(segments.size!==segmentPins.size||assets.size!==assetPins.size))throw new ProjectApplicationError('STORAGE_FAILED','complete exact native media source declarations');
  return {segments,assets};
}
