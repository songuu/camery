import {StoryboardPackageV08} from '@camery/ir';
import type {ProjectInitializationBinding,ProjectInitializationCommand} from './project-initialization-contracts.js';

/** Empty adopted scaffold only. No source rights, story review, episodes or ledger proofs are fabricated. */
export function initialProjectSnapshot(command:ProjectInitializationCommand,binding:ProjectInitializationBinding,nativeProjectId:string,packageId:string){
  const metadata=new Set(['schema_version','package_id','project','revision']);
  const collections=Object.fromEntries(Object.keys(StoryboardPackageV08.shape).filter(key=>!metadata.has(key)).map(key=>[key,[]]));
  // Native scope counts describe the actual snapshot. The requested count remains in the immutable command until outline adoption creates episodes.
  return StoryboardPackageV08.parse({...collections,schema_version:'0.8.0-draft',package_id:packageId,project:{id:nativeProjectId,title:command.title,mode:'studio',content_kind:'fiction',rights_status:'unknown',content_pack_versions:{},source_ids:[],scope:{label:command.scopeLabel,expected_episode_count:0,expected_scene_count:0,expected_required_beat_count:0}},revision:{number:1,status:'adopted',note:`Initial empty project; template ${binding.template}; requested episodes ${command.episodeCount}, none created; no story content or rights approval.`}});
}
