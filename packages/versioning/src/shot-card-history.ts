import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {shotCardSourceKey,type ShotCardSelection} from '@camery/ir/shot-card-selection';
import {VersioningError} from './errors.js';
import {jsonSignature} from './objects.js';
import type {VersionState} from './types.js';

/** A stored method source declaration never changes its card body under one exact release pin. Installation authority belongs to the host. */
export function assertShotCardHistory(state:VersionState,proposed:VersionState['head']):void{
  if(proposed.schema_version!=='0.9.0-draft')return;const known=new Map<string,string>();
  const remember=(selection:ShotCardSelection)=>{const key=shotCardSourceKey(selection),body=jsonSignature(selection.card),before=known.get(key);if(before!==undefined&&before!==body)throw new VersioningError('SHOT_CARD_HISTORY','/shots/method_card_selections','One exact method release/card identity has contradictory stored card bodies');known.set(key,body);};
  for(const row of state.revisions)if(row.collection==='shots'&&row.value?.['method_card_selections']!==undefined){const parsed=NativeShotSchema.safeParse(row.value);if(!parsed.success||parsed.data.id!==row.object_id||parsed.data.version!==row.version)throw new VersioningError('SHOT_CARD_HISTORY','/history/'+row.object_id,'Invalid owned shot card history');for(const selection of parsed.data.method_card_selections??[])remember(selection);}
  if(state.head.schema_version==='0.9.0-draft')for(const shot of state.head.shots)for(const selection of shot.method_card_selections??[])remember(selection);
  for(const shot of proposed.shots)for(const selection of shot.method_card_selections??[])remember(selection);
}
