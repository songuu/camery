import {describe,expect,it} from 'vitest';
import {ChangeSetV09,upgradeV08Package} from '@camery/ir/anchor-native-schema';
import {collectDirectorSceneSource} from '@camery/ir/director-plan-source';
import {collectBlockingSource} from '@camery/ir/blocking-source';
import {rhythmPlanReadSet} from '@camery/ir/rhythm-plan';
import {shotCardSelectionFields} from '@camery/ir/shot-card-selection';
import {adoptChangeSet,createVersionState,readNativeAnchorUsage,submitChangeSet} from '../src/index.js';
import {assertAnchorHistory} from '../src/anchor-history.js';
import {assertDirectorHistory} from '../src/director-history.js';
import {assertBlockingHistory} from '../src/blocking-history.js';
import {assertShotBlockingHistory} from '../src/shot-blocking-history.js';
import {assertShotCardHistory} from '../src/shot-card-history.js';
import {assertShotTakeHistory} from '../src/shot-take-history.js';
import {assertRhythmHistory} from '../src/rhythm-history.js';
import {VersioningError} from '../src/errors.js';
import {makeContinuityPackage} from './continuity-fixture.js';
import {fixtureId as id,makeSegment} from '../../ir/test/fixtures.js';

const actor={kind:'user' as const,id:id('v09-reviewer')};
const at='2026-12-08T10:30:00.000Z';
const H='a'.repeat(64);
const H2='b'.repeat(64);

function adopt(state:ReturnType<typeof createVersionState>,req:ReturnType<typeof ChangeSetV09.parse>){
  const sub=submitChangeSet(state,req);
  expect(sub.status,JSON.stringify(sub.issues)).toBe('candidate');
  return adoptChangeSet(sub.state,req.id,{actor,scope:{kind:'project',id:state.head.project.id},at,authorize:()=>true}).state;
}

describe('v0.9 native anchor, usage, director, blocking, rhythm, shot-card & shot-take history',()=>{
  it('validates anchor roots (character/scene/voice), views, bindings, usage graph & candidate impact',()=>{
    const v08=createVersionState(makeContinuityPackage());
    expect(()=>readNativeAnchorUsage(v08,id('any'),1)).toThrowError(VersioningError);

    let state=createVersionState(upgradeV08Package(makeContinuityPackage()));
    const imgAsset=state.head.assets.find(a=>a.media_type==='image'&&a.status==='ready')!;
    const scene=state.head.scenes[0]!;
    const loc=state.head.locations.find(l=>l.id===scene.location_id)!;
    const char=state.head.characters[0]!;
    const panel=state.head.panels[0]!;
    const shot=state.head.shots[0]!;

    const audAssetId=id('anc-ready-audio');
    const charAnchorId=id('anc-char');
    const sceneAnchorId=id('anc-scene');
    const voiceAnchorId=id('anc-voice');
    const viewId=id('anc-view-1');
    const sceneViewId=id('anc-scene-view');
    const voiceViewId=id('anc-voice-view');
    const bindPanelId=id('anc-bind-panel');
    const bindShotId=id('anc-bind-shot');

    // 1. Add ready audio asset + character/scene/voice anchors + views + panel/shot bindings
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('cs-anchors'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[],
      status:'candidate',
      ops:[
        {op_id:id('op-aud'),op:'add',collection:'assets',value:{id:audAssetId,version:1,media_type:'audio',status:'ready',origin:'uploaded',consent_ref:null,description:'林深试音样本',file:{path:'audio/voice.wav',mime_type:'audio/wav',sha256:H2},measured_seconds:3,quality_tier:'draft',derived_from:null,generated_from_segment:null}},
        {op_id:id('op-a1'),op:'add',collection:'anchors',value:{id:charAnchorId,version:1,kind:'character',label:'林深主锚点',description:'深蓝风衣',asset:{assetId:imgAsset.id,assetVersion:imgAsset.version,mediaType:'image',sha256:imgAsset.file!.sha256!}}},
        {op_id:id('op-a2'),op:'add',collection:'anchors',value:{id:sceneAnchorId,version:1,kind:'set',label:'书店主场景',description:'傍晚书店',asset:{assetId:imgAsset.id,assetVersion:imgAsset.version,mediaType:'image',sha256:imgAsset.file!.sha256!},production:{kind:'scene',scene:{id:scene.id,version:scene.version},location:{id:loc.id,version:loc.version},axis:{fromSpotId:loc.spots[0]!.id,toSpotId:loc.spots[1]!.id,description:'木桌到门口主轴'},lightingSentence:'傍晚暖光台灯'}}},
        {op_id:id('op-a3'),op:'add',collection:'anchors',value:{id:voiceAnchorId,version:1,kind:'voice',label:'林深声线',description:'低沉克制',asset:{assetId:audAssetId,assetVersion:1,mediaType:'audio',sha256:H2},production:{kind:'voice',character:{id:char.id,version:char.version},language:'zh-CN',delivery:'低沉稳定',source:{kind:'cloned',referenceAudio:{assetId:audAssetId,assetVersion:1,mediaType:'audio',sha256:H2}},emotions:[{key:'calm',label:'平静',direction:'克制平稳'}],dictionary:[],authorization:{state:'not_recorded'}}}},
        {op_id:id('op-v1'),op:'add',collection:'anchor_views',value:{id:viewId,version:1,label:'正脸视图',root:{kind:'anchor',id:charAnchorId,version:1},view:'front',asset:{assetId:imgAsset.id,assetVersion:imgAsset.version,mediaType:'image',sha256:imgAsset.file!.sha256!}}},
        {op_id:id('op-v2'),op:'add',collection:'anchor_views',value:{id:sceneViewId,version:1,label:'场景全景',root:{kind:'anchor',id:sceneAnchorId,version:1},view:'wide',asset:{assetId:imgAsset.id,assetVersion:imgAsset.version,mediaType:'image',sha256:imgAsset.file!.sha256!},sceneOrientation:'wide'}},
        {op_id:id('op-v3'),op:'add',collection:'anchor_views',value:{id:voiceViewId,version:1,label:'平静情绪',root:{kind:'anchor',id:voiceAnchorId,version:1},view:'calm',asset:{assetId:audAssetId,assetVersion:1,mediaType:'audio',sha256:H2},voiceEmotion:'calm'}},
        {op_id:id('op-b1'),op:'add',collection:'anchor_bindings',value:{id:bindPanelId,version:1,target:{kind:'panel',id:panel.id,version:panel.version},references:[{kind:'anchor',id:charAnchorId,version:1},{kind:'derived_view',id:viewId,version:1}]}},
        {op_id:id('op-b2'),op:'add',collection:'anchor_bindings',value:{id:bindShotId,version:1,target:{kind:'shot',id:shot.id,version:shot.version},references:[{kind:'derived_view',id:sceneViewId,version:1}]}},
      ],
    }));

    // Also link shot.anchor_refs directly
    const shotNow=state.head.shots[0]!;
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('cs-shot-ref'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:shotNow.id,version:shotNow.version}],
      status:'candidate',
      ops:[{op_id:id('op-sref'),op:'replace',collection:'shots',target:shotNow.id,value:{...structuredClone(shotNow),anchor_refs:[{id:charAnchorId,version:1},{id:viewId,version:1}]}}],
    }));

    // Read native anchor usage for character, scene, and voice anchors
    const charUsage=readNativeAnchorUsage(state,charAnchorId,1);
    expect(charUsage.current.length).toBeGreaterThanOrEqual(3);
    expect(charUsage.summary.currentPaths).toBeGreaterThanOrEqual(3);
    const sceneUsage=readNativeAnchorUsage(state,sceneAnchorId,1);
    expect(sceneUsage.current.length).toBeGreaterThanOrEqual(1);
    expect(sceneUsage.historical.length).toBeGreaterThanOrEqual(1);
    const voiceUsage=readNativeAnchorUsage(state,voiceAnchorId,1);
    expect(voiceUsage.current.length).toBeGreaterThanOrEqual(1);

    // Missing root / missing candidate errors
    expect(()=>readNativeAnchorUsage(state,id('missing-root'),1)).toThrowError(VersioningError);
    expect(()=>readNativeAnchorUsage(state,charAnchorId,1,id('missing-cand'))).toThrowError(VersioningError);

    // Submit a candidate updating charAnchorId -> readNativeAnchorUsage with candidateId shows stale impact!
    const oldAnchor=(state.head as typeof state.head & {anchors:Array<{id:string;version:number;description:string}>}).anchors.find(a=>a.id===charAnchorId)!;
    const candReq=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('cs-anc-v2'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:charAnchorId,version:1}],
      status:'candidate',
      ops:[{op_id:id('op-anc-v2'),op:'replace',collection:'anchors',target:charAnchorId,value:{...structuredClone(oldAnchor),description:'深蓝风衣（微调领口）'}}],
    });
    const sub=submitChangeSet(state,candReq);
    expect(sub.status).toBe('candidate');
    const impact=readNativeAnchorUsage(sub.state,charAnchorId,1,candReq.id);
    expect(impact.impacts.some(item=>item.change==='became_stale')).toBe(true);

    // Reject illegal category change / root move / target move
    const badKind=structuredClone(state.head);
    if(badKind.schema_version==='0.9.0-draft'){
      badKind.anchors[0]!.kind='prop';
      expect(()=>assertAnchorHistory(state,badKind)).toThrowError(VersioningError);
    }
    const badRoot=structuredClone(state.head);
    if(badRoot.schema_version==='0.9.0-draft'){
      badRoot.anchor_views[0]!.root={kind:'anchor',id:sceneAnchorId,version:1};
      expect(()=>assertAnchorHistory(state,badRoot)).toThrowError(VersioningError);
    }
    const badBind=structuredClone(state.head);
    if(badBind.schema_version==='0.9.0-draft'){
      badBind.anchor_bindings[0]!.target={kind:'shot',id:shotNow.id,version:shotNow.version};
      expect(()=>assertAnchorHistory(state,badBind)).toThrowError(VersioningError);
    }
  });

  it('validates director, blocking, shot-blocking, shot-card, shot-take & rhythm histories',()=>{
    let state=createVersionState(upgradeV08Package(makeContinuityPackage()));
    const head=state.head;
    if(head.schema_version!=='0.9.0-draft')throw new Error('expected v09');
    const scene=head.scenes[0]!;
    const loc=head.locations.find(l=>l.id===scene.location_id)!;
    const imgAsset=head.assets.find(a=>a.media_type==='image'&&a.status==='ready')!;
    const shot=head.shots[0]!;
    const ep=head.episodes.find(e=>e.id===scene.episode_id)!;
    const rend=head.renditions.find(r=>r.id===shot.rendition_id)!;

    // 1. Add scene root anchor + director plan
    const dirId=id('dir-plan-1');
    const sceneAncId=id('blk-scene-anc');
    const dirSrc=collectDirectorSceneSource(head,scene.id);
    const dirPlan={
      id:dirId,version:1,
      basedOn:{projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,scene:{id:dirSrc.scene.id,version:dirSrc.scene.version},episode:{id:dirSrc.episode.id,version:dirSrc.episode.version},readSet:dirSrc.readSet},
      statement:{purpose:'建立悬疑开场',emotion:'克制紧张',visualMotifs:['雨夜玻璃'],audienceKnowledge:'便签存在',withheldKnowledge:'发件人身份',notes:''},
    };
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-dir'),author:actor,base_revision:head.revision.number,base_revisions:[],status:'candidate',
      ops:[
        {op_id:id('op-sa'),op:'add',collection:'anchors',value:{id:sceneAncId,version:1,kind:'set',label:'书店锚点',description:'书店',asset:{assetId:imgAsset.id,assetVersion:imgAsset.version,mediaType:'image',sha256:imgAsset.file!.sha256!},production:{kind:'scene',scene:{id:scene.id,version:scene.version},location:{id:loc.id,version:loc.version},axis:{fromSpotId:loc.spots[0]!.id,toSpotId:loc.spots[1]!.id,description:'木桌到门口主轴'},lightingSentence:'傍晚暖光台灯'}}},
        {op_id:id('op-dp'),op:'add',collection:'director_plans',value:dirPlan},
      ],
    }));

    // Director history error: wrong projectId & moving to another scene
    const badDir=structuredClone(state.head);
    if(badDir.schema_version==='0.9.0-draft'){
      badDir.director_plans![0]!.basedOn.projectId=id('other-proj');
      expect(()=>assertDirectorHistory(state,badDir)).toThrowError(VersioningError);
      badDir.director_plans![0]!.basedOn.projectId=state.head.project.id;
      badDir.director_plans![0]!.basedOn.scene={id:state.head.scenes[1]!.id,version:1};
      expect(()=>assertDirectorHistory(state,badDir)).toThrowError(VersioningError);
    }

    // 2. Add blocking plan
    const h2=state.head;
    if(h2.schema_version!=='0.9.0-draft')throw new Error('expected v09');
    const blkId=id('blk-plan-1');
    const camId=id('blk-cam-1');
    const blkSrc=collectBlockingSource(h2,{scene:{id:scene.id,version:scene.version},director:{id:dirId,version:1},sceneRoot:{id:sceneAncId,version:1}});
    const blkPlan={
      id:blkId,version:1,
      basedOn:{projectId:h2.project.id,packageId:h2.package_id,snapshotRevision:h2.revision.number,scene:{id:scene.id,version:scene.version},episode:{id:ep.id,version:ep.version},director:{id:dirId,version:1},sceneRoot:{id:sceneAncId,version:1},location:{id:loc.id,version:loc.version},readSet:blkSrc.readSet,contextDigest:H},
      layout:{floor:{widthM:10,depthM:8,measurement:'user_declared' as const},axis:{from:{x:1,y:4},to:{x:9,y:4}},performers:[{character:{id:h2.characters[0]!.id,version:h2.characters[0]!.version},position:{x:3,y:4},headingDegrees:90}],cameras:[{id:camId,label:'主机位',position:{x:5,y:1},lookAt:{x:3,y:4},coverage:'wide' as const}]},
    };
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-blk'),author:actor,base_revision:h2.revision.number,base_revisions:[],status:'candidate',
      ops:[{op_id:id('op-blk'),op:'add',collection:'blocking_plans',value:blkPlan}],
    }));
    const badBlk=structuredClone(state.head);
    if(badBlk.schema_version==='0.9.0-draft'){
      badBlk.blocking_plans![0]!.basedOn.projectId=id('wrong-proj');
      expect(()=>assertBlockingHistory(state,badBlk)).toThrowError(VersioningError);
    }

    // 3. Attach shot blocking + shot method_card_selections + planned shot take + rhythm plan
    const h3=state.head;
    if(h3.schema_version!=='0.9.0-draft')throw new Error('expected v09');
    const curShot=h3.shots[0]!;
    const seg=makeSegment({id:id('v09-seg'),rendition_id:curShot.rendition_id,planned_duration:10});
    const takeId=id('v09-take-1');
    const take={id:takeId,version:1,shot_id:curShot.id,segment_revision_id:{id:seg.id,version:seg.version},materialization:'planned' as const,media_asset_id:null,source_in:null,source_out:null,planned_duration:4,timeline_offset:0,playback_rate:{numerator:1,denominator:1},audio_policy:'keep' as const,visible_speaker_id:null,status:'adopted' as const};
    const rhythmBasis=rhythmPlanReadSet(h3,ep.id,rend.id,'planned',[{key:'m1',shot:{id:curShot.id,version:curShot.version},offset:1,text:'入场节拍'}]);
    const rhythmId=id('rhythm-1');

    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-prod-all'),author:actor,base_revision:h3.revision.number,base_revisions:[{id:curShot.id,version:curShot.version}],status:'candidate',
      ops:[
        {op_id:id('op-seg'),op:'add',collection:'segments',value:seg},
        {op_id:id('op-tk'),op:'add',collection:'shot_takes',value:take},
        {op_id:id('op-rh'),op:'add',collection:'rhythm_plans',value:{id:rhythmId,version:1,basedOn:{projectId:h3.project.id,packageId:h3.package_id,snapshotRevision:h3.revision.number,episode:rhythmBasis.episode,rendition:rhythmBasis.rendition,timing:'planned',readSet:rhythmBasis.readSet},markers:[{key:'m1',shot:{id:curShot.id,version:curShot.version},offset:1,text:'入场节拍'}]}},
        {op_id:id('op-sb'),op:'replace',collection:'shots',target:curShot.id,value:{...structuredClone(curShot),camera_placement_id:camId,blocking:{plan:{id:blkId,version:1},reference:{kind:'none',reason:'当前镜位暂不绑定派生视图'}},...shotCardSelectionFields(curShot,[{pack:{id:'shot-cards',version:'1.0.0',digest:H},card:{id:'push-in',title:'推镜头',text:'缓慢推近突出关键决定。',shot:{family:'technique',intents:['decision'],keywords:['推镜头'],whenToUse:'强调人物心理变化',steps:['确定起幅','匀速推进','定格表情'],watchFor:['避免速度过快'],cameraHints:{shotSizes:['medium','close'],angles:['eye_level'],movements:['push']}}},reason:'突出发现便签瞬间'}])}},
      ],
    }));

    // Negative assertions on shot-blocking, shot-card, shot-take, and rhythm histories
    const badShotBlk=structuredClone(state.head);
    if(badShotBlk.schema_version==='0.9.0-draft'){
      badShotBlk.shots[0]!.blocking={plan:{id:id('missing-blk'),version:1},reference:{kind:'none',reason:'缺失布局'}};
      expect(()=>assertShotBlockingHistory(state,badShotBlk)).toThrowError(VersioningError);
    }
    const badCard=structuredClone(state.head);
    if(badCard.schema_version==='0.9.0-draft'){
      badCard.shots[0]!.method_card_selections![0]!.card.title='篡改标题';
      expect(()=>assertShotCardHistory(state,badCard)).toThrowError(VersioningError);
    }
    const badTake=structuredClone(state.head);
    if(badTake.schema_version==='0.9.0-draft'){
      badTake.shot_take_lineage=[{from_ids:[id('ghost-take')],to_ids:[takeId],revision:badTake.revision.number}];
      expect(()=>assertShotTakeHistory(state,badTake)).toThrowError(VersioningError);
      badTake.shot_take_lineage=[];
      badTake.shot_takes[0]!.segment_revision_id={id:id('missing-seg'),version:1};
      expect(()=>assertShotTakeHistory(state,badTake)).toThrowError(VersioningError);
    }
    const badRhythm=structuredClone(state.head);
    if(badRhythm.schema_version==='0.9.0-draft'){
      badRhythm.rhythm_plans![0]!.basedOn.projectId=id('other-rhythm-proj');
      expect(()=>assertRhythmHistory(state,badRhythm)).toThrowError(VersioningError);
      badRhythm.rhythm_plans![0]!.basedOn.projectId=state.head.project.id;
      badRhythm.rhythm_plans![0]!.basedOn.episode={id:state.head.episodes[1]!.id,version:1};
      expect(()=>assertRhythmHistory(state,badRhythm)).toThrowError(VersioningError);
    }

    // Exercise scene/episode-scoped adoption (covers engine.ts location() for director/blocking/rhythm/anchor_bindings)
    const h4=state.head;
    if(h4.schema_version==='0.9.0-draft'){
      const dpNow=h4.director_plans![0]!;
      const dpEdit=ChangeSetV09.parse({
        schema_version:'0.9.0-draft',id:id('cs-dp-scene-scope'),author:actor,base_revision:h4.revision.number,base_revisions:[{id:dpNow.id,version:dpNow.version}],status:'candidate',
        ops:[{op_id:id('op-dp-sc'),op:'replace',collection:'director_plans',target:dpNow.id,value:{...structuredClone(dpNow),statement:{...dpNow.statement,notes:'分场作用域采用'}}}],
      });
      const subDp=submitChangeSet(state,dpEdit);
      expect(subDp.status).toBe('candidate');
      state=adoptChangeSet(subDp.state,dpEdit.id,{actor,scope:{kind:'scene',id:scene.id},at,authorize:()=>true}).state;

      const rpNow=(state.head as typeof h4).rhythm_plans![0]!;
      const rpEdit=ChangeSetV09.parse({
        schema_version:'0.9.0-draft',id:id('cs-rp-ep-scope'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:rpNow.id,version:rpNow.version}],status:'candidate',
        ops:[{op_id:id('op-rp-ep'),op:'replace',collection:'rhythm_plans',target:rpNow.id,value:{...structuredClone(rpNow),markers:[{...rpNow.markers[0]!,text:'更新节拍'}]}}],
      });
      const subRp=submitChangeSet(state,rpEdit);
      expect(subRp.status).toBe('candidate');
      state=adoptChangeSet(subRp.state,rpEdit.id,{actor,scope:{kind:'episode',id:ep.id},at,authorize:()=>true}).state;
    }
  });

  it('exercises v08->v09 upgrade, concrete takes, transient lineage, anchor-history/usage & source-history edge cases',()=>{
    // Start from v08 and adopt real upgrade_schema to v09 so nativeStart & legacyShotRecordsExcluded paths run
    let state=createVersionState(makeContinuityPackage());
    const oldShot=state.head.shots[0]!;
    const v08Edit={
      schema_version:'0.8.0-draft' as const,id:id('v08-pre-shot'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:oldShot.id,version:oldShot.version}],status:'candidate' as const,
      ops:[{op_id:id('v08-pre-op'),op:'replace' as const,collection:'shots' as const,target:oldShot.id,value:{...structuredClone(oldShot),action:'升级前的旧动作'}}],
    };
    state=adoptChangeSet(submitChangeSet(state,v08Edit).state,v08Edit.id,{actor,scope:{kind:'project',id:state.head.project.id},at,authorize:()=>true}).state;

    const upg=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-upg-v09'),author:actor,base_revision:state.head.revision.number,base_revisions:[],status:'candidate',
      ops:[{op_id:id('op-upg-v09'),op:'upgrade_schema',from:'0.8.0-draft',to:'0.9.0-draft'}],
    });
    state=adopt(state,upg);

    // Add anchor + view + concrete video asset + segment + concrete take + binding
    const head=state.head;
    if(head.schema_version!=='0.9.0-draft')throw new Error('expected v09');
    const img=head.assets.find(a=>a.media_type==='image'&&a.status==='ready')!;
    const shot=head.shots[0]!;
    const ancId=id('upg-anc');
    const viewId=id('upg-view');
    const bindId=id('upg-bind');
    const segId=id('upg-seg');
    const vidId=id('upg-vid');
    const takeId=id('upg-take');
    const seg=makeSegment({id:segId,rendition_id:shot.rendition_id,planned_duration:10});
    const vidAsset={id:vidId,version:1,media_type:'video' as const,status:'ready' as const,origin:'generated' as const,consent_ref:null,description:'生成视频段',file:{path:'video/seg.mp4',mime_type:'video/mp4',sha256:H},measured_seconds:10,quality_tier:'draft' as const,derived_from:null,generated_from_segment:{id:segId,version:1}};
    const concreteTake={id:takeId,version:1,shot_id:shot.id,segment_revision_id:{id:segId,version:1},media_asset_id:{id:vidId,version:1},source_in:0.5,source_out:4.5,timeline_offset:0,playback_rate:{numerator:1,denominator:1},audio_policy:'keep' as const,visible_speaker_id:null,status:'adopted' as const};

    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-upg-content'),author:actor,base_revision:head.revision.number,base_revisions:[],status:'candidate',
      ops:[
        {op_id:id('op-u-a'),op:'add',collection:'anchors',value:{id:ancId,version:1,kind:'character',label:'角色',description:'描述',asset:{assetId:img.id,assetVersion:img.version,mediaType:'image',sha256:img.file!.sha256!}}},
        {op_id:id('op-u-v'),op:'add',collection:'anchor_views',value:{id:viewId,version:1,label:'正面',root:{kind:'anchor',id:ancId,version:1},view:'front',asset:{assetId:img.id,assetVersion:img.version,mediaType:'image',sha256:img.file!.sha256!}}},
        {op_id:id('op-u-b'),op:'add',collection:'anchor_bindings',value:{id:bindId,version:1,target:{kind:'shot',id:shot.id,version:shot.version},references:[{kind:'anchor',id:ancId,version:1}]}},
        {op_id:id('op-u-s'),op:'add',collection:'segments',value:seg},
        {op_id:id('op-u-vid'),op:'add',collection:'assets',value:vidAsset},
        {op_id:id('op-u-tk'),op:'add',collection:'shot_takes',value:concreteTake},
      ],
    }));

    // Usage on upgraded project counts legacyShotRecordsExcluded >= 1
    const u=readNativeAnchorUsage(state,ancId,1);
    expect(u.summary.legacyShotRecordsExcluded).toBeGreaterThanOrEqual(1);

    // Scope adoption for anchor_bindings (engine.ts lines 84-87)
    const curBind=(state.head as typeof head).anchor_bindings[0]!;
    const bindEdit=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-bind-sc'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:bindId,version:1}],status:'candidate',
      ops:[{op_id:id('op-bind-sc'),op:'replace',collection:'anchor_bindings',target:bindId,value:{...structuredClone(curBind),references:[{kind:'anchor',id:ancId,version:1},{kind:'derived_view',id:viewId,version:1}]}}],
    });
    state=adoptChangeSet(submitChangeSet(state,bindEdit).state,bindEdit.id,{actor,scope:{kind:'scene',id:shot.scene_id},at,authorize:()=>true}).state;

    // Candidate that introduces a new anchor_view -> impact has 'introduced'
    const newViewId=id('upg-view-2');
    const candIntro=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-cand-intro'),author:actor,base_revision:state.head.revision.number,base_revisions:[],status:'candidate',
      ops:[{op_id:id('op-cand-intro'),op:'add',collection:'anchor_views',value:{id:newViewId,version:1,label:'侧面',root:{kind:'anchor',id:ancId,version:1},view:'side',asset:null}}],
    });
    const subIntro=submitChangeSet(state,candIntro);
    expect(readNativeAnchorUsage(subIntro.state,ancId,1,candIntro.id).impacts.some(i=>i.change==='introduced')).toBe(true);

    // Concrete take negative checks: bad asset version, out-of-range source_out, invalid transientTakes
    const badConcrete=structuredClone(state.head);
    if(badConcrete.schema_version==='0.9.0-draft'){
      expect(()=>assertShotTakeHistory(state,badConcrete,[{bad:true}])).toThrowError(VersioningError);
      badConcrete.shot_takes[0]!.media_asset_id={id:id('missing-vid'),version:1};
      expect(()=>assertShotTakeHistory(state,badConcrete)).toThrowError(VersioningError);
      badConcrete.shot_takes[0]!.media_asset_id={id:vidId,version:1};
      (badConcrete.shot_takes[0] as {source_out:number}).source_out=9.9;
      expect(()=>assertShotTakeHistory(state,badConcrete)).toThrowError(VersioningError);
    }

    // Anchor history negative checks: bad asset sha256, contradictory revision, production kind mismatch, sceneViewRootIssue, voiceViewRootIssue
    const badSha=structuredClone(state.head);
    if(badSha.schema_version==='0.9.0-draft'){
      badSha.anchors[0]!.asset={assetId:img.id,assetVersion:img.version,mediaType:'image',sha256:H2};
      expect(()=>assertAnchorHistory(state,badSha)).toThrowError(VersioningError);
      badSha.anchors[0]!.asset=null;
      badSha.anchors[0]!.production={kind:'prop',physicalSize:{value:10,unit:'cm',description:'尺'}};
      expect(()=>assertAnchorHistory(state,badSha)).toThrowError(VersioningError);
      badSha.anchors[0]!.production=undefined;
      badSha.anchor_views[0]!.sceneOrientation='wide';
      expect(()=>assertAnchorHistory(state,badSha)).toThrowError(VersioningError);
      badSha.anchor_views[0]!.sceneOrientation=undefined;
      badSha.anchor_views[0]!.voiceEmotion='calm';
      expect(()=>assertAnchorHistory(state,badSha)).toThrowError(VersioningError);
    }

    // Contradictory revision history -> ANCHOR_HISTORY
    const corruptState=structuredClone(state);
    corruptState.revisions.push({collection:'anchors',object_id:ancId,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{...(state.head as typeof head).anchors[0]!,description:'篡改历史'}});
    expect(()=>assertAnchorHistory(corruptState,state.head)).toThrowError(VersioningError);
    expect(()=>readNativeAnchorUsage(corruptState,ancId,1)).toThrowError(VersioningError);
  });
});
