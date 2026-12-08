import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {shotCardSourceKey,type ShotCardSelection} from '@camery/ir/shot-card-selection';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {ChangeSet} from '@camery/ir';
import type {StoredVersionState} from '@camery/versioning/node';
import type {ProjectApplicationOptions} from './options.js';
import {ProjectApplicationError} from './intent-contracts.js';

/** Resolve new declarations against actual installed content; retained old declarations come only from owned adopted history. */
export function assertShotCardRequestSources(request:ChangeSet,stored:StoredVersionState,catalog:ProjectApplicationOptions['shotCards']):void{
  if(request.schema_version!=='0.9.0-draft')return;
  const known=new Map<string,ShotCardSelection['card']>();
  const remember=(value:unknown)=>{const parsed=NativeShotSchema.safeParse(value);if(!parsed.success)throw new ProjectApplicationError('STORAGE_FAILED','owned shot card source');for(const selection of parsed.data.method_card_selections??[])known.set(shotCardSourceKey(selection),selection.card);};
  if(stored.state.head.schema_version==='0.9.0-draft')for(const shot of stored.state.head.shots)remember(shot);
  for(const row of stored.state.revisions)if(row.collection==='shots'&&row.value?.['method_card_selections']!==undefined)remember(row.value);
  const shots=new Map(stored.state.head.shots.map(row=>[row.id,NativeShotSchema.parse(row)]));
  const inspect=(value:unknown)=>{
    const parsed=NativeShotSchema.safeParse(value);if(!parsed.success)throw new ProjectApplicationError('INVALID_INPUT','complete proposed shot card source');for(const selection of parsed.data.method_card_selections??[]){const previous=known.get(shotCardSourceKey(selection));if(previous){if(!jsonEqual(previous,selection.card))throw new ProjectApplicationError('CONFLICT','retained exact shot card body');continue;}
      if(!catalog)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','new shot card source is not installed');if(!jsonEqual(catalog.resolve(selection.pack,selection.card.id),selection.card))throw new ProjectApplicationError('CONFLICT','new shot card differs from exact installed original');
    }return parsed.data;
  };
  for(const op of request.ops){
    if(op.op==='add'&&op.collection==='shots'){const row=inspect(op.value);shots.set(row.id,row);}
    else if((op.op==='update'||op.op==='replace')&&op.collection==='shots'){const before=shots.get(op.target);if(!before)throw new ProjectApplicationError('INVALID_INPUT','actual sequential shot card target');shots.set(op.target,inspect(op.op==='replace'?op.value:{...before,...op.set}));}
    else if(op.op==='remove'&&op.collection==='shots')shots.delete(op.target);
    else if(op.op==='split'){shots.delete(op.target);for(const value of op.into){const row=inspect({...value,version:1});shots.set(row.id,row);}}
    else if(op.op==='merge'){for(const id of op.targets)shots.delete(id);const row=inspect({...op.into,version:1});shots.set(row.id,row);}
  }
}
