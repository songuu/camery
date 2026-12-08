import {describe,expect,it} from 'vitest';
import {makeContinuityPackage} from '../../ir/test/continuity-ledger-fixture.js';
import {fixtureId,makeSegment} from '../../ir/test/fixtures.js';
import {upgradeV08Package} from '@camery/ir/anchor-native-schema';
import type {ModeCapabilitySnapshot,ModelShootabilityQuery,ModelShootabilitySource} from '@camery/ir/model-shootability';
import {analyzeModelShootability,ModelShootabilityError} from '../src/model-shootability.js';

const H='a'.repeat(64);
const H2='b'.repeat(64);

function cap<T>(value:T,verification:'documented'|'unverified'='documented'){
  return {value,verification,modeVersion:'1.0.0',source:'test',evaluationIds:[]};
}

function makeFixture(){
  const pkg=upgradeV08Package(makeContinuityPackage());
  const shot=structuredClone(pkg.shots[0]!);
  const rendition=structuredClone(pkg.renditions.find(r=>r.id===shot.rendition_id)!);
  const line=structuredClone(pkg.lines[0]!);
  const char1=pkg.characters[0]!.id;
  const char2=pkg.characters[1]?.id??fixtureId('ms-char-2');
  const app1=pkg.appearances[0]!.id;
  const app2=pkg.appearances[1]?.id??fixtureId('ms-app-2');
  const spot1=shot.start_state.characters[0]?.spot_id??pkg.locations[0]!.spots[0]!.id;
  const asset1=fixtureId('ms-asset-1');

  shot.beat_refs=[line.beat_id];
  shot.action='角色稳步走向桌前。';
  shot.production_tier='video';
  shot.camera={...shot.camera,movement:'static'};
  shot.start_state={...shot.start_state,characters:[{character_id:char1,appearance_id:app1,spot_id:spot1,holding:[]}]};
  shot.end_state={...shot.end_state,characters:[{character_id:char1,appearance_id:app1,spot_id:spot1,holding:[]}]};

  const seg=makeSegment({
    id:fixtureId('ms-seg-1'),
    rendition_id:shot.rendition_id,
    planned_duration:5,
    target_mode:'demo-video',
    continuity_from:null,
  });

  const take={
    id:fixtureId('ms-take-1'),
    version:1,
    shot_id:shot.id,
    segment_revision_id:{id:seg.id,version:seg.version},
    materialization:'planned' as const,
    media_asset_id:null,
    source_in:null,
    source_out:null,
    planned_duration:4,
    timeline_offset:0,
    playback_rate:{numerator:1,denominator:1},
    audio_policy:'keep' as const,
    visible_speaker_id:null,
    status:'adopted' as const,
  };

  line.kind='on_screen';
  line.only_rendition_ids=null;
  const aspectRatio=rendition.kind==='video'?rendition.aspect_ratio:'16:9';

  const mode:ModeCapabilitySnapshot={
    pin:{id:'demo-video',version:'1.0.0',digest:H},
    kind:'video',
    layers:['keyframe','video'],
    capabilities:{
      durationSeconds:cap({min:2,max:10}),
      maxReferenceImages:cap(2),
      firstFrame:cap(true),
      lastFrame:cap(true),
      nativeAudio:cap(true),
      lipsync:cap(true),
      aspectRatios:cap([aspectRatio,'9:16']),
      resolutions:cap([{width:1920,height:1080}]),
      inputSlots:cap([{name:'first_frame',modality:'image'},{name:'ref_a',modality:'image'}]),
      promptLimits:cap({unit:'characters',softMax:500,hardMax:2000}),
      maxConcurrency:cap(4),
    },
  };

  const inputAsset={
    id:asset1,version:1,currentVersion:1 as number|null,mediaType:'image' as const,status:'ready' as const,sha256:H2,measuredSeconds:null,
  };

  const query:ModelShootabilityQuery={
    expectedProjectId:pkg.project.id,
    expectedSnapshotRevision:pkg.revision.number,
    expectedWriteVersion:1,
    expectedModeCatalogDigest:H,
    shot:{id:shot.id,version:shot.version},
    segment:{id:seg.id,version:seg.version},
    mode:mode.pin,
    layer:'video',
    resolution:{width:1920,height:1080},
    inputs:[{role:'first_frame',slot:'first_frame',asset:{id:asset1,version:1}}],
    nativeAudio:true,
    lipsync:true,
  };

  const source:ModelShootabilitySource={
    projectKey:'demo-proj',
    projectId:pkg.project.id,
    packageId:pkg.package_id,
    snapshotRevision:pkg.revision.number,
    writeVersion:1,
    packageDigest:H,
    shot:{id:shot.id,version:shot.version},
    segment:seg,
    rendition,
    shots:[shot],
    takes:[take],
    lines:[line],
    inputAssets:[inputAsset],
    readSet:[
      {id:shot.id,version:shot.version},{id:take.id,version:take.version},{id:line.id,version:line.version},
      {id:rendition.id,version:rendition.version},{id:seg.id,version:seg.version},{id:asset1,version:1},
    ],
    association:'exact_take',
  };

  return {query,source,mode,modeCatalogDigest:H,char2,app2,spot1,asset1};
}

describe('model shootability analysis',()=>{
  it('returns no_known_blocker for a fully compatible video shot setup',()=>{
    const f=makeFixture();
    const report=analyzeModelShootability(f);
    expect(report.verdict).toBe('no_known_blocker');
    expect(report.issues).toEqual([]);
    expect(report.mediaProof).toBe('not_loaded');
    expect(report.nativeState).toBe('not_changed');
  });

  it('rejects invalid input, oversized input, and digest/source conflicts',()=>{
    const f=makeFixture();
    expect(()=>analyzeModelShootability({...f,query:{bad:true}})).toThrowError(ModelShootabilityError);
    try{analyzeModelShootability({...f,modeCatalogDigest:H2});}
    catch(err){expect(err).toBeInstanceOf(ModelShootabilityError);expect((err as ModelShootabilityError).code).toBe('CONFLICT');}

    const hugeQuery={...f.query,extra:'x'.repeat(20_000)};
    try{analyzeModelShootability({...f,query:hugeQuery});}
    catch(err){expect(err).toBeInstanceOf(ModelShootabilityError);expect((err as ModelShootabilityError).code).toBe('INPUT_LIMIT');}
  });

  it('flags mode/layer mismatch, unbound segment, unknown capabilities, and unsupported specs',()=>{
    const f=makeFixture();
    f.mode.kind='image';
    f.mode.layers=['anchor'];
    f.query.segment=null;
    f.source.segment=null;
    f.source.takes=[];
    f.source.association='no_segment';
    f.source.readSet=[
      {id:f.source.shot.id,version:f.source.shot.version},
      {id:f.source.rendition.id,version:f.source.rendition.version},
      {id:f.source.lines[0]!.id,version:f.source.lines[0]!.version},
      {id:f.asset1,version:1},
    ];
    f.query.resolution=null;
    f.mode.capabilities.aspectRatios=cap(null,'unverified');
    f.mode.capabilities.firstFrame=cap(false);
    f.mode.capabilities.nativeAudio=cap(null,'unverified');
    f.mode.capabilities.lipsync=cap(false);
    f.mode.capabilities.maxReferenceImages=cap(0);
    f.mode.capabilities.inputSlots=cap(null,'unverified');

    const report=analyzeModelShootability(f);
    expect(report.verdict).toBe('blocked');
    const codes=report.issues.map(i=>i.code);
    expect(codes).toEqual(expect.arrayContaining([
      'MODE_KIND_MISMATCH',
      'COMPILER_LAYER_MISSING',
      'GENERATION_DURATION_UNBOUND',
      'CAPABILITY_UNKNOWN',
      'RESOLUTION_NOT_SELECTED',
      'FRAME_ROLE_UNSUPPORTED',
      'AUDIO_CAPABILITY_UNSUPPORTED',
      'REFERENCE_COUNT_EXCEEDED',
    ]));
  });

  it('flags duration, aspect ratio, resolution, input asset issues, slot multiplicity, and lexical staging warnings',()=>{
    const f=makeFixture();
    const asset2=fixtureId('ms-asset-2');
    f.source.segment!.planned_duration=25;
    f.source.segment!.target_mode='other-mode';
    f.source.segment!.continuity_from={id:fixtureId('prev-seg'),version:1};
    f.source.takes=[];
    f.source.association='unbound';
    if(f.source.rendition.kind==='video')f.source.rendition.aspect_ratio='4:3';
    f.query.resolution={width:640,height:360};
    f.mode.capabilities.lastFrame=cap(null,'unverified');
    f.mode.capabilities.maxReferenceImages=cap(null,'unverified');
    f.query.inputs=[
      {role:'first_frame',slot:'unknown_slot',asset:{id:f.asset1,version:1}},
      {role:'last_frame',slot:'unknown_slot',asset:{id:asset2,version:1}},
    ];
    f.source.inputAssets=[
      {id:f.asset1,version:1,currentVersion:null,mediaType:'video',status:'planned',sha256:null,measuredSeconds:3},
      {id:asset2,version:1,currentVersion:2,mediaType:'image',status:'ready',sha256:H2,measuredSeconds:null},
    ];
    f.source.lines=[];
    f.source.shots[0]!.production_tier='lipsync';
    f.source.shots[0]!.camera.movement='orbit';
    f.source.shots[0]!.action='两人在爆炸火光中扭打。';
    f.source.shots[0]!.start_state.characters.push({character_id:f.char2,appearance_id:f.app2,spot_id:f.spot1,holding:[]});
    f.source.readSet=[
      {id:f.source.shot.id,version:f.source.shot.version},{id:f.source.rendition.id,version:f.source.rendition.version},{id:f.source.segment!.id,version:f.source.segment!.version},
      {id:f.asset1,version:1},{id:asset2,version:1},
    ];

    const report=analyzeModelShootability(f);
    expect(report.verdict).toBe('blocked');
    const codes=report.issues.map(i=>i.code);
    expect(codes).toEqual(expect.arrayContaining([
      'DURATION_OUTSIDE_MODE',
      'SHOT_SEGMENT_UNBOUND',
      'SEGMENT_MODE_DIFFERS',
      'CONTINUITY_INPUT_NOT_ASSUMED',
      'ASPECT_RATIO_UNSUPPORTED',
      'RESOLUTION_UNSUPPORTED',
      'INPUT_NOT_IMAGE',
      'INPUT_NOT_READY',
      'INPUT_ID_RETIRED',
      'PINNED_OLD_INPUT',
      'IMAGE_SLOT_UNSUPPORTED',
      'SLOT_MULTIPLICITY_UNKNOWN',
      'MULTI_PERSON_INTERACTION',
      'MOVING_MULTI_PERSON_STAGING',
      'VISUAL_EFFECT_REVIEW',
      'VISIBLE_DIALOGUE_NOT_DECLARED',
    ]));
  });

  it('handles keyframe layer, unverified duration/resolution, and non-video rendition',()=>{
    const f=makeFixture();
    f.mode.kind='video';
    f.mode.capabilities.durationSeconds=cap(null,'unverified');
    f.mode.capabilities.resolutions=cap(null,'unverified');
    f.query.layer='keyframe';
    f.query.segment=null;
    f.query.nativeAudio=false;
    f.query.lipsync=false;
    f.query.inputs=[];
    f.source.segment=null;
    f.source.takes=[];
    f.source.inputAssets=[];
    f.source.association='no_segment';
    f.source.rendition={id:f.source.rendition.id,version:f.source.rendition.version,label:'有声版',readiness:'planned',kind:'audio'};
    f.source.readSet=[{id:f.source.shot.id,version:f.source.shot.version},{id:f.source.lines[0]!.id,version:f.source.lines[0]!.version},{id:f.source.rendition.id,version:f.source.rendition.version}];

    const f2=makeFixture();
    f2.mode.capabilities.durationSeconds=cap(null,'unverified');
    const r2=analyzeModelShootability(f2);
    expect(r2.issues.some(i=>i.code==='CAPABILITY_UNKNOWN'&&i.capability==='durationSeconds')).toBe(true);

    const report=analyzeModelShootability(f);
    const codes=report.issues.map(i=>i.code);
    expect(codes).toEqual(expect.arrayContaining(['MODE_KIND_MISMATCH','VIDEO_RENDITION_REQUIRED','CAPABILITY_UNKNOWN']));
  });
});
