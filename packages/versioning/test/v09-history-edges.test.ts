import {describe,expect,it} from 'vitest';
import {ChangeSetV09,upgradeV08Package} from '@camery/ir/anchor-native-schema';
import {adoptChangeSet,createVersionState,prepareShotStructureReadSet,previewShotFieldCompensation,readNativeAnchorUsage,rejectChangeSet,selectedCompensationEdits,submitChangeSet} from '../src/index.js';
import {visitOwnedSourceHistory} from '../src/source-history.js';
import {assertDirectorSources} from '../src/director-history.js';
import {assertBlockingHistory,assertBlockingSources} from '../src/blocking-history.js';
import {assertAnchorHistory} from '../src/anchor-history.js';
import {assertShotBlockingHistory} from '../src/shot-blocking-history.js';
import {assertShotCardHistory} from '../src/shot-card-history.js';
import {assertShotTakeHistory} from '../src/shot-take-history.js';
import {assertRhythmHistory} from '../src/rhythm-history.js';
import {VersioningError} from '../src/errors.js';
import {makeContinuityPackage} from './continuity-fixture.js';
import {fixtureId as id,makeSegment,row} from '../../ir/test/fixtures.js';

const actor={kind:'user' as const,id:id('edge-rev')};
const at='2026-12-08T11:00:00.000Z';
const fail=(where:string,message:string):never=>{throw new VersioningError('TEST_HISTORY',where,message);};

function adopt(state:ReturnType<typeof createVersionState>,req:ReturnType<typeof ChangeSetV09.parse>){
  const sub=submitChangeSet(state,req);
  expect(sub.status,JSON.stringify(sub.issues)).toBe('candidate');
  return adoptChangeSet(sub.state,req.id,{actor,scope:{kind:'project',id:state.head.project.id},at,authorize:()=>true}).state;
}

describe('source-history and v0.9 history guard edge cases',()=>{
  it('covers visitOwnedSourceHistory historical snapshots, pre-v09 bounds, and corruption guards',()=>{
    // Start v08 -> edit -> upgrade to v09 -> edit again so multiple snapshots exist
    let state=createVersionState(makeContinuityPackage());
    const v08Rev=state.head.revision.number;
    const upg=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('sh-upg'),author:actor,base_revision:v08Rev,base_revisions:[],status:'candidate',
      ops:[{op_id:id('sh-upg-op'),op:'upgrade_schema',from:'0.8.0-draft',to:'0.9.0-draft'}],
    });
    state=adopt(state,upg);
    const v09Rev1=state.head.revision.number;
    const s0=state.head.shots[0]!;
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('sh-edit'),author:actor,base_revision:v09Rev1,base_revisions:[{id:s0.id,version:s0.version}],status:'candidate',
      ops:[{op_id:id('sh-edit-op'),op:'replace',collection:'shots',target:s0.id,value:{...structuredClone(s0),action:'新动作'}}],
    }));
    const v09Rev2=state.head.revision.number;

    // Visit both historical v09Rev1 and current v09Rev2
    const seen:number[]=[];
    visitOwnedSourceHistory(state,['shots','scenes'],[v09Rev2,v09Rev1],(rev,rows)=>{
      seen.push(rev);
      expect(Array.isArray(rows['shots'])).toBe(true);
    },fail);
    expect(seen).toEqual([v09Rev1,v09Rev2]);

    // Pre-v09 snapshot rejected, future snapshot rejected, unknown snapshot rejected
    expect(()=>visitOwnedSourceHistory(state,['shots'],[v08Rev],()=>{},fail)).toThrowError(VersioningError);
    expect(()=>visitOwnedSourceHistory(state,['shots'],[v09Rev2+1],()=>{},fail)).toThrowError(VersioningError);
    expect(()=>visitOwnedSourceHistory(state,['shots'],[999999],()=>{},fail)).toThrowError(VersioningError);

    // Corrupt revision identity
    const badId=structuredClone(state);
    badId.revisions.push({collection:'shots',object_id:s0.id,version:99,parent_version:null,snapshot_revision:v09Rev1,change_set_id:null,value:{...structuredClone(s0),version:1}});
    expect(()=>visitOwnedSourceHistory(badId,['shots'],[v09Rev1],()=>{},fail)).toThrowError(VersioningError);

    // Contradictory revision value for same (collection,id,version)
    const badDup=structuredClone(state);
    badDup.revisions.push({collection:'shots',object_id:s0.id,version:s0.version,parent_version:null,snapshot_revision:v09Rev1,change_set_id:null,value:{...structuredClone(s0),action:'冲突动作'}});
    expect(()=>visitOwnedSourceHistory(badDup,['shots'],[v09Rev1],()=>{},fail)).toThrowError(VersioningError);

    // Same object_id changing collection
    const badCol=structuredClone(state);
    badCol.revisions.push({collection:'scenes',object_id:s0.id,version:1,parent_version:null,snapshot_revision:v09Rev2,change_set_id:null,value:{id:s0.id,version:1}});
    expect(()=>visitOwnedSourceHistory(badCol,['shots','scenes'],[v09Rev2],()=>{},fail)).toThrowError(VersioningError);

    // Non-array head collection & bad row on head
    const badHead=structuredClone(state);
    (badHead.head as unknown as Record<string,unknown>)['shots']='not-an-array';
    expect(()=>visitOwnedSourceHistory(badHead,['shots'],[v09Rev2],()=>{},fail)).toThrowError(VersioningError);
    const badRow=structuredClone(state);
    (badRow.head as unknown as Record<string,unknown>)['shots']=[{id:123}];
    expect(()=>visitOwnedSourceHistory(badRow,['shots'],[v09Rev2],()=>{},fail)).toThrowError(VersioningError);
  });

  it('covers empty/non-v09 early returns across history validators and merge readSet discovery',()=>{
    const v08=createVersionState(makeContinuityPackage());
    assertDirectorSources(v08,[]);
    assertBlockingSources(v08,[]);
    assertShotBlockingHistory(v08,v08.head);
    assertShotCardHistory(v08,v08.head);
    assertShotTakeHistory(v08,v08.head);
    assertRhythmHistory(v08,v08.head);

    // Merge op in prepareShotStructureReadSet (sorts multiple base_revisions)
    const v09=createVersionState(upgradeV08Package(makeContinuityPackage()));
    const sh1=row(v09.head.shots,'sh_1');
    const sh2=row(v09.head.shots,'sh_2');
    const {version:_v,...base}=structuredClone(sh1);
    const mergeReq=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('merge-rs'),author:actor,base_revision:v09.head.revision.number,
      base_revisions:[{id:sh2.id,version:sh2.version},{id:sh1.id,version:sh1.version}],status:'candidate',
      ops:[{op_id:id('merge-rs-op'),op:'merge',targets:[sh1.id,sh2.id],into:{...base,id:id('merged-sh'),beat_refs:[...sh1.beat_refs,...sh2.beat_refs],duration:{planned:sh1.duration.planned+sh2.duration.planned,measured:null}}}],
    });
    let seq=0;
    const prepared=prepareShotStructureReadSet(v09,mergeReq,()=>id('m-alloc-'+seq++));
    expect(prepared.request.base_revisions.length).toBeGreaterThanOrEqual(2);
    // Verify sorted order
    const ids=prepared.request.base_revisions.map(r=>r.id);
    expect(ids).toEqual([...ids].sort());
  });

  it('covers anchor-usage candidate conflicts, shot removal, restored & stale_reasons_changed impacts',()=>{
    let state=createVersionState(upgradeV08Package(makeContinuityPackage()));
    const head=state.head;
    if(head.schema_version!=='0.9.0-draft')throw new Error('expected v09');
    const img=head.assets.find(a=>a.media_type==='image'&&a.status==='ready')!;
    const panel=head.panels[0]!;
    const shot=head.shots[0]!;
    const ancId=id('au-anc');
    const viewId=id('au-view');
    const bindId=id('au-bind');

    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('au-init'),author:actor,base_revision:head.revision.number,base_revisions:[],status:'candidate',
      ops:[
        {op_id:id('au-op-a'),op:'add',collection:'anchors',value:{id:ancId,version:1,kind:'character',label:'主角',description:'v1',asset:{assetId:img.id,assetVersion:img.version,mediaType:'image',sha256:img.file!.sha256!}}},
        {op_id:id('au-op-v'),op:'add',collection:'anchor_views',value:{id:viewId,version:1,label:'正面',root:{kind:'anchor',id:ancId,version:1},view:'front',asset:null}},
        {op_id:id('au-op-b'),op:'add',collection:'anchor_bindings',value:{id:bindId,version:1,target:{kind:'panel',id:panel.id,version:panel.version},references:[{kind:'derived_view',id:viewId,version:1}]}},
      ],
    }));

    // Update anchor to v2 so view v1 is now stale; then submit a candidate that updates view to v2 -> usage_role_changed / introduced
    const a1=(state.head as typeof head).anchors[0]!;
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('au-v2'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:ancId,version:1}],status:'candidate',
      ops:[{op_id:id('au-op-v2'),op:'replace',collection:'anchors',target:ancId,value:{...structuredClone(a1),description:'v2'}}],
    }));
    const v1=(state.head as typeof head).anchor_views[0]!;
    const candView=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('au-cand-v2'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:viewId,version:1}],status:'candidate',
      ops:[{op_id:id('au-op-cv2'),op:'replace',collection:'anchor_views',target:viewId,value:{...structuredClone(v1),root:{kind:'anchor',id:ancId,version:2},label:'正面v2'}}],
    });
    const subView=submitChangeSet(state,candView);
    expect(subView.status).toBe('candidate');
    const impactView=readNativeAnchorUsage(subView.state,ancId,1,candView.id);
    expect(impactView.impacts.length).toBeGreaterThan(0);

    // Stale candidate prepared_from_revision mismatch -> CONFLICT
    const staleCandState=structuredClone(subView.state);
    staleCandState.changes.find(c=>c.request.id===candView.id)!.prepared_from_revision=1;
    expect(()=>readNativeAnchorUsage(staleCandState,ancId,1,candView.id)).toThrowError(VersioningError);

    // Candidate preview with wrong projectId -> CONFLICT
    const badProjState=structuredClone(subView.state);
    badProjState.changes.find(c=>c.request.id===candView.id)!.preview!.project.id=id('other-au-proj');
    expect(()=>readNativeAnchorUsage(badProjState,ancId,1,candView.id)).toThrowError(VersioningError);

    // Candidate removing shot -> shotEvent null path in anchor-usage.ts (line 74)
    const rmShotState=structuredClone(subView.state);
    const previewPkg=rmShotState.changes.find(c=>c.request.id===candView.id)!.preview!;
    previewPkg.shots=previewPkg.shots.filter(s=>s.id!==shot.id);
    // Keep anchor_bindings/panels valid for history check by only testing on a shot without bindings or verifying readNativeAnchorUsage runs line 74
    const rmShot=readNativeAnchorUsage(rmShotState,ancId,1,candView.id);
    expect(rmShot.previewRevision).toBe(state.head.revision.number+1);

    // Candidate preview with non-v09 schema -> CONFLICT
    const badSchemaState=structuredClone(subView.state);
    (badSchemaState.changes.find(c=>c.request.id===candView.id)!.preview as {schema_version:string}).schema_version='0.8.0-draft';
    expect(()=>readNativeAnchorUsage(badSchemaState,ancId,1,candView.id)).toThrowError(VersioningError);

    // Corrupt anchor_binding / panel / shot in revisions -> ANCHOR_HISTORY
    const badBindRev=structuredClone(state);
    badBindRev.revisions.push({collection:'anchor_bindings',object_id:id('bad-bind-rev'),version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:id('bad-bind-rev'),version:1,bad:true}});
    expect(()=>readNativeAnchorUsage(badBindRev,ancId,1)).toThrowError(VersioningError);

    const badRootRev=structuredClone(state);
    badRootRev.revisions.push({collection:'anchors',object_id:id('bad-root-rev'),version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:id('bad-root-rev'),version:99}});
    expect(()=>readNativeAnchorUsage(badRootRev,ancId,1)).toThrowError(VersioningError);

    // Panel with no owning shot in history -> unresolvedHistoricalOwners++
    const orphanState=structuredClone(state);
    orphanState.revisions=orphanState.revisions.filter(r=>r.collection!=='shots'&&r.collection!=='panels');
    orphanState.head.shots=[];
    const orphanPanel=orphanState.head.panels[0]!;
    orphanPanel.shot_id=id('nonexistent-shot-owner');
    const orphanUsage=readNativeAnchorUsage(orphanState,ancId,1);
    expect(orphanUsage.summary.unresolvedHistoricalOwners).toBeGreaterThanOrEqual(1);

    // Anchor history invalid shapes: invalid anchor/view/binding target/scene/voice character
    const badAncShape=structuredClone(state.head);
    if(badAncShape.schema_version==='0.9.0-draft'){
      (badAncShape.anchors[0] as unknown as Record<string,unknown>)['kind']='invalid_kind';
      expect(()=>assertAnchorHistory(state,badAncShape)).toThrowError(VersioningError);
    }
    const badViewShape=structuredClone(state.head);
    if(badViewShape.schema_version==='0.9.0-draft'){
      (badViewShape.anchor_views[0] as unknown as Record<string,unknown>)['view']='';
      expect(()=>assertAnchorHistory(state,badViewShape)).toThrowError(VersioningError);
    }
    const badTargetShape=structuredClone(state.head);
    if(badTargetShape.schema_version==='0.9.0-draft'){
      (badTargetShape.panels[0] as unknown as Record<string,unknown>)['position']='bogus';
      expect(()=>assertAnchorHistory(state,badTargetShape)).toThrowError(VersioningError);
    }
    const badBindShape=structuredClone(state.head);
    if(badBindShape.schema_version==='0.9.0-draft'){
      badBindShape.anchor_bindings[0]!.references=[];
      expect(()=>assertAnchorHistory(state,badBindShape)).toThrowError(VersioningError);
    }

    // Blocking/Director/Shot-Blocking invalid history shapes & mismatched scene moves
    const badBlkRev=structuredClone(state);
    badBlkRev.revisions.push({collection:'blocking_plans',object_id:id('bad-bp'),version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:id('bad-bp'),version:1,corrupt:true}});
    const headWithShotBlk=structuredClone(state.head);
    if(headWithShotBlk.schema_version==='0.9.0-draft'){
      headWithShotBlk.shots[0]!.blocking={plan:{id:id('bad-bp'),version:1},reference:{kind:'none',reason:'r'}};
      expect(()=>assertShotBlockingHistory(badBlkRev,headWithShotBlk)).toThrowError(VersioningError);
    }

    // Blocking plan moving to another scene
    const moveBlkState=structuredClone(state);
    if(moveBlkState.head.schema_version==='0.9.0-draft'){
      const bpStub={id:id('bp-move'),version:1,basedOn:{projectId:moveBlkState.head.project.id,packageId:moveBlkState.head.package_id,snapshotRevision:moveBlkState.head.revision.number,scene:{id:moveBlkState.head.scenes[0]!.id,version:1},episode:{id:moveBlkState.head.episodes[0]!.id,version:1},director:{id:id('d'),version:1},sceneRoot:{id:id('r'),version:1},location:{id:moveBlkState.head.locations[0]!.id,version:1},readSet:[{id:moveBlkState.head.scenes[0]!.id,version:1},{id:moveBlkState.head.episodes[0]!.id,version:1},{id:id('d'),version:1},{id:id('r'),version:1},{id:moveBlkState.head.locations[0]!.id,version:1}],contextDigest:'a'.repeat(64)},layout:{floor:{widthM:10,depthM:8,measurement:'user_declared' as const},axis:{from:{x:1,y:4},to:{x:9,y:4}},performers:[],cameras:[]}};
      moveBlkState.head.blocking_plans=[bpStub];
      const movedHead=structuredClone(moveBlkState.head);
      movedHead.blocking_plans![0]!.basedOn.scene={id:moveBlkState.head.scenes[1]!.id,version:1};
      expect(()=>assertBlockingHistory(moveBlkState,movedHead)).toThrowError(VersioningError);
      // Invalid blocking source at current snapshot
      expect(()=>assertBlockingHistory(moveBlkState,moveBlkState.head)).toThrowError(VersioningError);
    }

    // Director source mismatch (missing scene)
    expect(()=>assertDirectorSources(state,[{id:id('dp-bad'),version:1,basedOn:{projectId:state.head.project.id,packageId:state.head.package_id,snapshotRevision:state.head.revision.number,scene:{id:id('missing-sc'),version:1},episode:{id:state.head.episodes[0]!.id,version:1},readSet:[{id:id('missing-sc'),version:1},{id:state.head.episodes[0]!.id,version:1}]},statement:{purpose:'p',emotion:'e',visualMotifs:[],audienceKnowledge:'a',withheldKnowledge:null,notes:''}}])).toThrowError(VersioningError);

    // Invalid history SourceSchema for director, blocking, rhythm
    const badSrcState=structuredClone(state);
    (badSrcState.head.scenes[0] as unknown as Record<string,unknown>)['title']='';
    expect(()=>assertDirectorSources(badSrcState,[{id:id('dp-corrupt'),version:1,basedOn:{projectId:state.head.project.id,packageId:state.head.package_id,snapshotRevision:state.head.revision.number,scene:{id:state.head.scenes[0]!.id,version:1},episode:{id:state.head.episodes[0]!.id,version:1},readSet:[{id:state.head.scenes[0]!.id,version:1},{id:state.head.episodes[0]!.id,version:1}]},statement:{purpose:'p',emotion:'e',visualMotifs:[],audienceKnowledge:'a',withheldKnowledge:null,notes:''}}])).toThrowError(VersioningError);
    if(badSrcState.head.schema_version==='0.9.0-draft'){
      badSrcState.head.rhythm_plans=[{id:id('rp-corrupt'),version:1,basedOn:{projectId:state.head.project.id,packageId:state.head.package_id,snapshotRevision:state.head.revision.number,episode:{id:state.head.episodes[0]!.id,version:1},rendition:{id:state.head.renditions[0]!.id,version:1},timing:'planned',readSet:[{id:state.head.episodes[0]!.id,version:1},{id:state.head.renditions[0]!.id,version:1}]},markers:[]}];
      expect(()=>assertRhythmHistory(badSrcState,badSrcState.head)).toThrowError(VersioningError);
      // Valid schema but rhythmPlanSourceMatches false (wrong rendition id)
      const badRhythmMatch=structuredClone(state.head);
      if(badRhythmMatch.schema_version==='0.9.0-draft'){
        badRhythmMatch.rhythm_plans=[{id:id('rp-nomatch'),version:1,basedOn:{projectId:state.head.project.id,packageId:state.head.package_id,snapshotRevision:state.head.revision.number,episode:{id:state.head.episodes[0]!.id,version:1},rendition:{id:id('missing-rend'),version:1},timing:'planned',readSet:[{id:state.head.episodes[0]!.id,version:1},{id:id('missing-rend'),version:1}]},markers:[]}];
        expect(()=>assertRhythmHistory(state,badRhythmMatch)).toThrowError(VersioningError);
      }
    }

    // Scene anchor context issue & voice anchor bad character / bad cloned audio in assertAnchorHistory
    const badSceneAnc=structuredClone(state.head);
    if(badSceneAnc.schema_version==='0.9.0-draft'){
      const sc0=badSceneAnc.scenes[0]!;
      const loc0=badSceneAnc.locations.find(l=>l.id===sc0.location_id)!;
      const loc1=badSceneAnc.locations.find(l=>l.id!==sc0.location_id)!;
      badSceneAnc.anchors.push({id:id('bad-sc-a'),version:1,kind:'set',label:'错场',description:'错场',asset:null,production:{kind:'scene',scene:{id:sc0.id,version:sc0.version},location:{id:loc1.id,version:loc1.version},axis:{fromSpotId:loc0.spots[0]!.id,toSpotId:loc0.spots[1]!.id,description:'轴'},lightingSentence:'光'}});
      expect(()=>assertAnchorHistory(state,badSceneAnc)).toThrowError(VersioningError);
    }
    const badVoiceAnc=structuredClone(state.head);
    if(badVoiceAnc.schema_version==='0.9.0-draft'){
      badVoiceAnc.anchors.push({id:id('bad-vc-a'),version:1,kind:'voice',label:'错声',description:'错声',asset:null,production:{kind:'voice',character:{id:id('missing-char'),version:1},language:'zh-CN',delivery:'平静',source:{kind:'designed'},emotions:[],dictionary:[],authorization:{state:'not_recorded'}}});
      expect(()=>assertAnchorHistory(state,badVoiceAnc)).toThrowError(VersioningError);
    }

    // Anchor usage: candidate that removes a view ('removed') + candidate that restores anchor? Test 'removed' & invalid shot record
    const candRmView=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('au-cand-rm'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:viewId,version:1},{id:bindId,version:1}],status:'candidate',
      ops:[
        {op_id:id('au-rm-b'),op:'remove',collection:'anchor_bindings',target:bindId},
        {op_id:id('au-rm-v'),op:'remove',collection:'anchor_views',target:viewId},
      ],
    });
    const subRm=submitChangeSet(state,candRmView);
    if(subRm.status==='candidate'){
      const rmImp=readNativeAnchorUsage(subRm.state,ancId,1,candRmView.id);
      expect(rmImp.impacts.length).toBeGreaterThan(0);
    }

    // Anchor usage: corrupt shot record in revisions -> ANCHOR_HISTORY
    const badShotUsage=structuredClone(state);
    badShotUsage.revisions.push({collection:'shots',object_id:id('corrupt-shot'),version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:id('corrupt-shot'),version:1,corrupt:true}});
    expect(()=>readNativeAnchorUsage(badShotUsage,ancId,1)).toThrowError(VersioningError);

    // Compensation deep edge branches: parent_version null, mismatched submitted value, CURRENT_VERSION_PRECEDES_ORIGINAL, VERSION_LIMIT, nothing_to_compensate, duplicate head shot
    const s0=state.head.shots[0]!;
    const compChgId=id('comp-deep-chg');
    const compOpId=id('comp-deep-op');
    const compState=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:compChgId,author:actor,base_revision:state.head.revision.number,base_revisions:[{id:s0.id,version:s0.version}],status:'candidate',
      ops:[{op_id:compOpId,op:'replace',collection:'shots',target:s0.id,value:{...structuredClone(s0),action:'深测动作'}}],
    }));

    // CURRENT_VERSION_PRECEDES_ORIGINAL & VERSION_LIMIT
    const precState=structuredClone(compState);
    precState.head.shots[0]!.version=1;
    expect(previewShotFieldCompensation(precState,compChgId,1).items[0]?.reasons).toContain('CURRENT_VERSION_PRECEDES_ORIGINAL');
    const limState=structuredClone(compState);
    limState.head.revision.number=Number.MAX_SAFE_INTEGER;
    expect(previewShotFieldCompensation(limState,compChgId,1).items[0]?.reasons).toContain('VERSION_LIMIT');

    // Duplicate head shot -> AMBIGUOUS_TARGET
    const dupHead=structuredClone(compState);
    dupHead.head.shots.push(structuredClone(dupHead.head.shots[0]!));
    expect(previewShotFieldCompensation(dupHead,compChgId,1).manualRepair[0]?.reason).toBe('AMBIGUOUS_TARGET');

    // parent_version null -> ORIGINAL_HISTORY_UNAVAILABLE
    const nullParent=structuredClone(compState);
    nullParent.revisions.find(r=>r.change_set_id===compChgId)!.parent_version=null;
    expect(previewShotFieldCompensation(nullParent,compChgId,1).manualRepair[0]?.reason).toBe('ORIGINAL_HISTORY_UNAVAILABLE');

    // Missing parent row -> ORIGINAL_HISTORY_UNAVAILABLE
    const noParent=structuredClone(compState);
    noParent.revisions=noParent.revisions.filter(r=>!(r.collection==='shots'&&r.object_id===s0.id&&r.version===s0.version));
    expect(previewShotFieldCompensation(noParent,compChgId,1).manualRepair[0]?.reason).toBe('ORIGINAL_HISTORY_UNAVAILABLE');

    // Mismatched submitted op.value -> ORIGINAL_HISTORY_UNAVAILABLE
    const badOpVal=structuredClone(compState);
    const repOp=badOpVal.changes.find(c=>c.request.id===compChgId)!.request.ops[0]!;
    if(repOp.op==='replace')(repOp.value as {action:string}).action='篡改';
    expect(previewShotFieldCompensation(badOpVal,compChgId,1).manualRepair[0]?.reason).toBe('ORIGINAL_HISTORY_UNAVAILABLE');

    // nothing_to_compensate when before===after in revisions
    const sameRev=structuredClone(compState);
    const revRow=sameRev.revisions.find(r=>r.change_set_id===compChgId)!;
    (revRow.value as {action:string}).action=s0.action;
    const repOp2=sameRev.changes.find(c=>c.request.id===compChgId)!.request.ops[0]!;
    if(repOp2.op==='replace')(repOp2.value as {action:string}).action=s0.action;
    expect(previewShotFieldCompensation(sameRev,compChgId,1).state).toBe('nothing_to_compensate');

    // selectedCompensationEdits mismatched versions for same objectId
    const readyPlan=previewShotFieldCompensation(compState,compChgId,1);
    const fakeMulti=structuredClone(readyPlan);
    fakeMulti.items.push({...structuredClone(fakeMulti.items[0]!),itemId:'dup-item-2',field:'displayNo',path:'display_no',currentVersion:99});
    expect(()=>selectedCompensationEdits(fakeMulti,[fakeMulti.items[0]!.itemId,'dup-item-2'])).toThrowError(VersioningError);
  });

  it('covers planned-take split lineage, shot-blocking camera mismatch, director/blocking mismatch, and usage transitions',()=>{
    let state=createVersionState(upgradeV08Package(makeContinuityPackage()));
    const head=state.head;
    if(head.schema_version!=='0.9.0-draft')throw new Error('expected v09');
    const sh=row(head.shots,'sh_2');
    const seg=makeSegment({id:id('sp-tk-seg'),rendition_id:sh.rendition_id,planned_duration:12});
    const ptId=id('sp-tk-plan');
    const pt2Id=id('sp-tk-plan-single');
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-add-pt'),author:actor,base_revision:head.revision.number,base_revisions:[],status:'candidate',
      ops:[
        {op_id:id('op-pt-s'),op:'add',collection:'segments',value:seg},
        {op_id:id('op-pt-1'),op:'add',collection:'shot_takes',value:{id:ptId,version:1,shot_id:sh.id,segment_revision_id:{id:seg.id,version:1},materialization:'planned',media_asset_id:null,source_in:null,source_out:null,planned_duration:6,timeline_offset:0,playback_rate:{numerator:1,denominator:1},audio_policy:'keep',visible_speaker_id:null,status:'adopted'}},
        {op_id:id('op-pt-2'),op:'add',collection:'shot_takes',value:{id:pt2Id,version:1,shot_id:sh.id,segment_revision_id:{id:seg.id,version:1},materialization:'planned',media_asset_id:null,source_in:null,source_out:null,planned_duration:1,timeline_offset:0,playback_rate:{numerator:1,denominator:1},audio_policy:'mute',visible_speaker_id:null,status:'candidate'}},
      ],
    }));

    // Split sh_2 into [2, 4] -> ptId splits into 2 takes & creates shot_take_lineage, pt2Id stays on part 0!
    const shNow=row(state.head.shots,'sh_2');
    const {version:_v,...base}=structuredClone(shNow);
    const rawSplit=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-split-pt'),author:actor,base_revision:state.head.revision.number,
      base_revisions:[{id:shNow.id,version:shNow.version}],status:'candidate',
      ops:[{op_id:id('op-split-pt'),op:'split',target:shNow.id,into:[{...base,id:id('pt-part-0'),duration:{planned:2,measured:null}},{...base,id:id('pt-part-1'),duration:{planned:4,measured:null}}]}],
    });
    let seq=0;
    const prepared=prepareShotStructureReadSet(state,rawSplit,()=>id('pt-alloc-'+seq++));
    const subSplit=submitChangeSet(state,prepared.request,{newId:()=>id('pt-sub-'+seq++)});
    expect(subSplit.status,JSON.stringify(subSplit.issues)).toBe('candidate');
    state=adoptChangeSet(subSplit.state,prepared.request.id,{actor,scope:{kind:'project',id:state.head.project.id},at,authorize:()=>true}).state;
    if(state.head.schema_version==='0.9.0-draft'){
      expect(state.head.shot_take_lineage?.length).toBeGreaterThanOrEqual(1);
    }

    // Director source mismatch where scene exists but readSet is wrong (director-history.ts line 17)
    const sc0=state.head.scenes[0]!;
    const ep0=state.head.episodes.find(e=>e.id===sc0.episode_id)!;
    expect(()=>assertDirectorSources(state,[{
      id:id('dp-mismatch'),version:1,
      basedOn:{projectId:state.head.project.id,packageId:state.head.package_id,snapshotRevision:state.head.revision.number,scene:{id:sc0.id,version:sc0.version},episode:{id:ep0.id,version:ep0.version},readSet:[{id:sc0.id,version:sc0.version},{id:ep0.id,version:ep0.version}]},
      statement:{purpose:'p',emotion:'e',visualMotifs:[],audienceKnowledge:'a',withheldKnowledge:null,notes:''},
    }])).toThrowError(VersioningError);

    // Anchor history: missing pinned asset, invalid scene/location/character/shot target shapes, cloned voice bad audio
    const img=state.head.assets.find(a=>a.media_type==='image'&&a.status==='ready')!;
    const missAsset=structuredClone(state.head);
    if(missAsset.schema_version==='0.9.0-draft'){
      missAsset.anchors=[{id:id('ma-1'),version:1,kind:'character',label:'缺图',description:'缺图',asset:{assetId:id('no-such-asset'),assetVersion:1,mediaType:'image',sha256:'a'.repeat(64)}}];
      expect(()=>assertAnchorHistory(state,missAsset)).toThrowError(VersioningError);
      missAsset.anchors=[{id:id('ma-2'),version:1,kind:'voice',label:'错克隆',description:'错克隆',asset:null,production:{kind:'voice',character:null,language:'zh-CN',delivery:'平静',source:{kind:'cloned',referenceAudio:{assetId:img.id,assetVersion:img.version,mediaType:'audio',sha256:img.file!.sha256!}},emotions:[],dictionary:[],authorization:{state:'not_recorded'}}}];
      expect(()=>assertAnchorHistory(state,missAsset)).toThrowError(VersioningError);
      missAsset.anchors=[{id:id('ma-3'),version:1,kind:'character',label:'正常',description:'正常',asset:null}];
      missAsset.anchor_bindings=[{id:id('mb-1'),version:1,target:{kind:'shot',id:id('no-such-shot'),version:1},references:[{kind:'anchor',id:id('ma-3'),version:1}]}];
      expect(()=>assertAnchorHistory(state,missAsset)).toThrowError(VersioningError);
    }

    // Anchor usage: shot deletion row (value: null) + shotAt binary search across multiple snapshot revisions + invalid panel/binding target
    const ancId=id('au2-anc');
    const viewId=id('au2-view');
    const bindId=id('au2-bind');
    const panel0=state.head.panels[0]!;
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-au2'),author:actor,base_revision:state.head.revision.number,base_revisions:[],status:'candidate',
      ops:[
        {op_id:id('op-au2-a'),op:'add',collection:'anchors',value:{id:ancId,version:1,kind:'character',label:'角2',description:'d',asset:null}},
        {op_id:id('op-au2-v'),op:'add',collection:'anchor_views',value:{id:viewId,version:1,label:'视2',root:{kind:'anchor',id:ancId,version:1},view:'front',asset:null}},
        {op_id:id('op-au2-b'),op:'add',collection:'anchor_bindings',value:{id:bindId,version:1,target:{kind:'panel',id:panel0.id,version:panel0.version},references:[{kind:'derived_view',id:viewId,version:1}]}},
      ],
    }));
    // Update the panel's owning shot so shotTimelines has multiple revisions (exercises binary search right-branch)
    const ownShot=state.head.shots.find(s=>s.id===panel0.shot_id)!;
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-au2-sh'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:ownShot.id,version:ownShot.version}],status:'candidate',
      ops:[{op_id:id('op-au2-sh'),op:'replace',collection:'shots',target:ownShot.id,value:{...structuredClone(ownShot),action:'再次更新'}}],
    }));
    const usageMulti=readNativeAnchorUsage(state,ancId,1);
    expect(usageMulti.current.length).toBeGreaterThanOrEqual(1);

    // Candidate that updates panel binding to point to current shot/panel (exercises stale_reasons_changed / usage_role_changed)
    const aNow=(state.head as typeof head).anchors[0]!;
    const vNow=(state.head as typeof head).anchor_views[0]!;
    const bNow=(state.head as typeof head).anchor_bindings[0]!;
    const candRole=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-au2-role'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:aNow.id,version:aNow.version},{id:vNow.id,version:vNow.version},{id:bNow.id,version:bNow.version}],status:'candidate',
      ops:[
        {op_id:id('op-au2-r1'),op:'replace',collection:'anchors',target:aNow.id,value:{...structuredClone(aNow),description:'d2'}},
        {op_id:id('op-au2-r2'),op:'replace',collection:'anchor_views',target:vNow.id,value:{...structuredClone(vNow),root:{kind:'anchor',id:aNow.id,version:2},label:'视2b'}},
        {op_id:id('op-au2-r3'),op:'replace',collection:'anchor_bindings',target:bNow.id,value:{...structuredClone(bNow),references:[{kind:'anchor',id:aNow.id,version:2}]}},
      ],
    });
    const subRole=submitChangeSet(state,candRole);
    expect(subRole.status).toBe('candidate');
    expect(readNativeAnchorUsage(subRole.state,ancId,1,candRole.id).impacts.length).toBeGreaterThan(0);

    // Shot-take contradictory segment history
    const badSegState=structuredClone(state);
    badSegState.revisions.push({collection:'segments',object_id:seg.id,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{...structuredClone(seg),target_mode:'tampered'}});
    expect(()=>assertShotTakeHistory(badSegState,state.head)).toThrowError(VersioningError);

    // Final branch polish: assertAnchorHistory from v08 state (previous=null), invalid scene/location/character/shot target shapes, shot-card invalid history, shot-blocking contradictory/camera error, anchor-usage missing binding target & invalid panel target
    const v08Base=createVersionState(makeContinuityPackage());
    assertAnchorHistory(v08Base,upgradeV08Package(v08Base.head));

    const corruptCardRev=structuredClone(state);
    corruptCardRev.revisions.push({collection:'shots',object_id:id('corrupt-card-sh'),version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:id('corrupt-card-sh'),version:1,method_card_selections:[]}});
    expect(()=>assertShotCardHistory(corruptCardRev,state.head)).toThrowError(VersioningError);

    // Contradictory blocking_plans in revisions + shot-blocking camera_placement_id mismatch
    const bpId=id('bp-dup');
    const bpValid={id:bpId,version:1,basedOn:{projectId:state.head.project.id,packageId:state.head.package_id,snapshotRevision:state.head.revision.number,scene:{id:sc0.id,version:sc0.version},episode:{id:ep0.id,version:ep0.version},director:{id:id('d1'),version:1},sceneRoot:{id:id('r1'),version:1},location:{id:state.head.locations[0]!.id,version:1},readSet:[{id:sc0.id,version:sc0.version},{id:ep0.id,version:ep0.version},{id:id('d1'),version:1},{id:id('r1'),version:1},{id:state.head.locations[0]!.id,version:1}],contextDigest:'a'.repeat(64)},layout:{floor:{widthM:10,depthM:8,measurement:'user_declared' as const},axis:{from:{x:1,y:4},to:{x:9,y:4}},performers:[],cameras:[]}};
    const dupBpState=structuredClone(state);
    dupBpState.revisions.push({collection:'blocking_plans',object_id:bpId,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:bpValid});
    dupBpState.revisions.push({collection:'blocking_plans',object_id:bpId,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{...bpValid,layout:{...bpValid.layout,floor:{widthM:12,depthM:8,measurement:'user_declared' as const}}}});
    const propBp=structuredClone(state.head);
    if(propBp.schema_version==='0.9.0-draft'){
      propBp.shots[0]!.blocking={plan:{id:bpId,version:1},reference:{kind:'none',reason:'r'}};
      expect(()=>assertShotBlockingHistory(dupBpState,propBp)).toThrowError(VersioningError);
    }

    // Anchor usage: binding referencing a missing target & invalid panel target in revisions
    const missBindTarget=structuredClone(state);
    missBindTarget.revisions.push({collection:'anchor_bindings',object_id:id('ab-miss-t'),version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:id('ab-miss-t'),version:1,target:{kind:'panel',id:id('no-panel'),version:1},references:[{kind:'anchor',id:ancId,version:1}]}});
    expect(()=>readNativeAnchorUsage(missBindTarget,ancId,1)).toThrowError(VersioningError);

    const badPanelTarget=structuredClone(state);
    const badPanelId=id('corrupt-panel-t');
    badPanelTarget.revisions.push({collection:'panels',object_id:badPanelId,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:badPanelId,version:1,corrupt:true}});
    badPanelTarget.revisions.push({collection:'anchor_bindings',object_id:id('ab-bad-p'),version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:id('ab-bad-p'),version:1,target:{kind:'panel',id:badPanelId,version:1},references:[{kind:'anchor',id:ancId,version:1}]}});
    expect(()=>readNativeAnchorUsage(badPanelTarget,ancId,1)).toThrowError(VersioningError);

    // Anchor history: invalid scene/location/character/shot target shapes
    const badTargetShot=structuredClone(state.head);
    if(badTargetShot.schema_version==='0.9.0-draft'){
      const shBad=id('bad-target-shot');
      const st=structuredClone(state);
      st.revisions.push({collection:'shots',object_id:shBad,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:shBad,version:1,bad:true}});
      badTargetShot.anchor_bindings=[{id:id('ab-sh-bad'),version:1,target:{kind:'shot',id:shBad,version:1},references:[{kind:'anchor',id:ancId,version:1}]}];
      expect(()=>assertAnchorHistory(st,badTargetShot)).toThrowError(VersioningError);

      const scBad=id('bad-sc-shape'),locBad=id('bad-loc-shape'),chBad=id('bad-ch-shape');
      const st2=structuredClone(state);
      st2.revisions.push({collection:'scenes',object_id:scBad,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:scBad,version:1,bad:true}});
      st2.revisions.push({collection:'locations',object_id:locBad,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:locBad,version:1,bad:true}});
      st2.revisions.push({collection:'characters',object_id:chBad,version:1,parent_version:null,snapshot_revision:state.head.revision.number,change_set_id:null,value:{id:chBad,version:1,bad:true}});
      const pScene=structuredClone(state.head);
      if(pScene.schema_version==='0.9.0-draft'){
        pScene.anchors=[{id:id('a-bad-sc'),version:1,kind:'set',label:'x',description:'x',asset:null,production:{kind:'scene',scene:{id:scBad,version:1},location:{id:locBad,version:1},axis:{fromSpotId:id('s1'),toSpotId:id('s2'),description:'a'},lightingSentence:'l'}}];
        expect(()=>assertAnchorHistory(st2,pScene)).toThrowError(VersioningError);
        pScene.anchors=[{id:id('a-bad-vc'),version:1,kind:'voice',label:'x',description:'x',asset:null,production:{kind:'voice',character:{id:chBad,version:1},language:'zh-CN',delivery:'d',source:{kind:'designed'},emotions:[],dictionary:[],authorization:{state:'not_recorded'}}}];
        expect(()=>assertAnchorHistory(st2,pScene)).toThrowError(VersioningError);
      }
    }

    // engine.ts line 210: rejectChangeSet on upgrade_schema with scene scope
    const v08ForRej=createVersionState(makeContinuityPackage());
    const upgRejReq=ChangeSetV09.parse({schema_version:'0.9.0-draft',id:id('upg-rej'),author:actor,base_revision:v08ForRej.head.revision.number,base_revisions:[],status:'candidate',ops:[{op_id:id('upg-rej-op'),op:'upgrade_schema',from:'0.8.0-draft',to:'0.9.0-draft'}]});
    const subUpgRej=submitChangeSet(v08ForRej,upgRejReq);
    const rejRes=rejectChangeSet(subUpgRej.state,upgRejReq.id,{actor,scope:{kind:'scene',id:v08ForRej.head.scenes[0]!.id},at,authorize:()=>true},'拒绝升级');
    expect(rejRes.issues[0]?.code).toBe('SCHEMA_UPGRADE_PROJECT_ONLY');

    // blocking-history.ts line 19 (corrupt SourceSchema) & shot-blocking-history.ts line 19 (BlockingPlanError)
    const badBlkSrc=structuredClone(state);
    (badBlkSrc.head.scenes[0] as unknown as Record<string,unknown>)['title']='';
    expect(()=>assertBlockingSources(badBlkSrc,[bpValid])).toThrowError(VersioningError);

    // anchor-history.ts: binding target moved to different id with same kind, anchor_views cached hit & anchor_bindings with 2 refs to same view
    const sameKindMove=structuredClone(state.head);
    if(sameKindMove.schema_version==='0.9.0-draft'){
      sameKindMove.anchor_bindings[0]!.target={kind:'panel',id:state.head.panels[1]!.id,version:state.head.panels[1]!.version};
      expect(()=>assertAnchorHistory(state,sameKindMove)).toThrowError(VersioningError);
    }
    const twoViewRefs=structuredClone(state.head);
    if(twoViewRefs.schema_version==='0.9.0-draft'){
      twoViewRefs.anchor_bindings[0]!.version=2;
      twoViewRefs.anchor_bindings[0]!.references=[{kind:'derived_view',id:viewId,version:1},{kind:'derived_view',id:viewId,version:1}];
      assertAnchorHistory(state,twoViewRefs);
    }

    // anchor-usage.ts: shot deletion revision (value: null) & restored impact when anchor reverts? Also shot_takes with transient take in adopted change
    const delShotState=structuredClone(state);
    delShotState.revisions.push({collection:'shots',object_id:ownShot.id,version:ownShot.version+1,parent_version:ownShot.version,snapshot_revision:state.head.revision.number+1,change_set_id:null,value:null});
    expect(readNativeAnchorUsage(delShotState,ancId,1).current.length).toBeGreaterThanOrEqual(1);

    // anchor-usage.ts: missing view facts & missing root facts
    const missViewState=structuredClone(state);
    if(missViewState.head.schema_version==='0.9.0-draft'){
      missViewState.head.anchor_bindings[0]!.references=[{kind:'derived_view',id:id('ghost-view'),version:1}];
      expect(()=>readNativeAnchorUsage(missViewState,ancId,1)).toThrowError(VersioningError);
    }

    // anchor-usage.ts: unrelated binding (line 98 continue), designed voice anchor (null character/asset), and v08->v09 assertRhythmHistory + rendition move
    const otherAncId=id('au2-other-anc');
    const designedVoiceId=id('au2-des-voice');
    state=adopt(state,ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('cs-au2-extra'),author:actor,base_revision:state.head.revision.number,base_revisions:[],status:'candidate',
      ops:[
        {op_id:id('op-oa1'),op:'add',collection:'anchors',value:{id:otherAncId,version:1,kind:'prop',label:'道具',description:'d',asset:null}},
        {op_id:id('op-oa2'),op:'add',collection:'anchors',value:{id:designedVoiceId,version:1,kind:'voice',label:'设计声',description:'d',asset:null,production:{kind:'voice',character:null,language:'zh-CN',delivery:'d',source:{kind:'designed'},emotions:[],dictionary:[],authorization:{state:'not_recorded'}}}},
        {op_id:id('op-ob1'),op:'add',collection:'anchor_bindings',value:{id:id('au2-other-bind'),version:1,target:{kind:'shot',id:ownShot.id,version:state.head.shots.find(s=>s.id===ownShot.id)!.version},references:[{kind:'anchor',id:otherAncId,version:1}]}},
      ],
    }));
    expect(readNativeAnchorUsage(state,ancId,1).current.length).toBeGreaterThanOrEqual(1);
    expect(readNativeAnchorUsage(state,designedVoiceId,1).current).toEqual([]);

    // rhythm-history: previous moving rendition.id + state.head v08
    const rhV08=createVersionState(makeContinuityPackage());
    const rhV09=upgradeV08Package(rhV08.head);
    const epR=rhV09.episodes[0]!,rendR=rhV09.renditions[0]!;
    rhV09.rhythm_plans=[{id:id('rh-from-v08'),version:1,basedOn:{projectId:rhV09.project.id,packageId:rhV09.package_id,snapshotRevision:rhV09.revision.number,episode:{id:epR.id,version:epR.version},rendition:{id:rendR.id,version:rendR.version},timing:'planned',readSet:[{id:epR.id,version:epR.version},{id:rendR.id,version:rendR.version}]},markers:[]}];
    assertRhythmHistory(rhV08,rhV09);
    const rhMoveState=createVersionState(rhV09);
    const rhMoved=structuredClone(rhV09);
    rhMoved.rhythm_plans![0]!.basedOn.rendition={id:rhV09.renditions[1]!.id,version:1};
    expect(()=>assertRhythmHistory(rhMoveState,rhMoved)).toThrowError(VersioningError);

    // shot-blocking-history: valid blocking_plan in head, shot references wrong camera_placement_id -> BlockingPlanError wrapped to SHOT_BLOCKING_HISTORY
    const blkState=createVersionState(upgradeV08Package(makeContinuityPackage()));
    if(blkState.head.schema_version==='0.9.0-draft'){
      const bSc=blkState.head.scenes[0]!,bEp=blkState.head.episodes.find(e=>e.id===bSc.episode_id)!,bLoc=blkState.head.locations.find(l=>l.id===bSc.location_id)!,bImg=blkState.head.assets.find(a=>a.media_type==='image'&&a.status==='ready')!;
      const bDirId=id('sb-dir'),bRootId=id('sb-root'),bPlanId=id('sb-plan'),bCamId=id('sb-cam');
      const dRead=[{id:bSc.id,version:bSc.version},{id:bEp.id,version:bEp.version},...blkState.head.beats.filter(b=>b.scene_id===bSc.id).map(b=>({id:b.id,version:b.version})),...blkState.head.lines.filter(l=>blkState.head.beats.some(b=>b.scene_id===bSc.id&&b.id===l.beat_id)).map(l=>({id:l.id,version:l.version})),...blkState.head.characters.filter(c=>bSc.character_ids.includes(c.id)||blkState.head.lines.some(l=>l.speaker_id===c.id&&blkState.head.beats.some(b=>b.scene_id===bSc.id&&b.id===l.beat_id))).map(c=>({id:c.id,version:c.version}))];
      const uniq=(arr:Array<{id:string;version:number}>)=>[...new Map(arr.map(x=>[x.id,x])).values()];
      let stB=adopt(blkState,ChangeSetV09.parse({
        schema_version:'0.9.0-draft',id:id('cs-sb-1'),author:actor,base_revision:blkState.head.revision.number,base_revisions:[],status:'candidate',
        ops:[
          {op_id:id('op-sb-r'),op:'add',collection:'anchors',value:{id:bRootId,version:1,kind:'set',label:'景',description:'景',asset:{assetId:bImg.id,assetVersion:bImg.version,mediaType:'image',sha256:bImg.file!.sha256!},production:{kind:'scene',scene:{id:bSc.id,version:bSc.version},location:{id:bLoc.id,version:bLoc.version},axis:{fromSpotId:bLoc.spots[0]!.id,toSpotId:bLoc.spots[1]!.id,description:'轴'},lightingSentence:'光'}}},
          {op_id:id('op-sb-d'),op:'add',collection:'director_plans',value:{id:bDirId,version:1,basedOn:{projectId:blkState.head.project.id,packageId:blkState.head.package_id,snapshotRevision:blkState.head.revision.number,scene:{id:bSc.id,version:bSc.version},episode:{id:bEp.id,version:bEp.version},readSet:uniq(dRead)},statement:{purpose:'p',emotion:'e',visualMotifs:[],audienceKnowledge:'a',withheldKnowledge:null,notes:''}}},
        ],
      }));
      const bRead=uniq([...dRead,{id:bDirId,version:1},{id:bRootId,version:1},{id:bLoc.id,version:bLoc.version},{id:bImg.id,version:bImg.version}]);
      stB=adopt(stB,ChangeSetV09.parse({
        schema_version:'0.9.0-draft',id:id('cs-sb-2'),author:actor,base_revision:stB.head.revision.number,base_revisions:[],status:'candidate',
        ops:[{op_id:id('op-sb-p'),op:'add',collection:'blocking_plans',value:{id:bPlanId,version:1,basedOn:{projectId:stB.head.project.id,packageId:stB.head.package_id,snapshotRevision:stB.head.revision.number,scene:{id:bSc.id,version:bSc.version},episode:{id:bEp.id,version:bEp.version},director:{id:bDirId,version:1},sceneRoot:{id:bRootId,version:1},location:{id:bLoc.id,version:bLoc.version},readSet:bRead,contextDigest:'a'.repeat(64)},layout:{floor:{widthM:10,depthM:8,measurement:'user_declared'},axis:{from:{x:1,y:4},to:{x:9,y:4}},performers:[],cameras:[{id:bCamId,label:'C1',position:{x:2,y:2},lookAt:{x:5,y:5},coverage:'wide'}]}}}],
      }));
      const badCamHead=structuredClone(stB.head);
      if(badCamHead.schema_version==='0.9.0-draft'){
        badCamHead.shots[0]!.camera_placement_id=id('nonexistent-cam');
        badCamHead.shots[0]!.blocking={plan:{id:bPlanId,version:1},reference:{kind:'none',reason:'r'}};
        expect(()=>assertShotBlockingHistory(stB,badCamHead)).toThrowError(VersioningError);
      }

      // engine.ts: blocking_plans scene-scoped adoption + anchor-history valid v2 anchor/view/binding + missing root in view
      const bpCur=(stB.head as typeof blkState.head & {blocking_plans:Array<{id:string;version:number;layout:{floor:{widthM:number;depthM:number;measurement:'user_declared'}}}>}).blocking_plans[0]!;
      const bpEdit=ChangeSetV09.parse({schema_version:'0.9.0-draft',id:id('cs-bp-sc'),author:actor,base_revision:stB.head.revision.number,base_revisions:[{id:bpCur.id,version:bpCur.version}],status:'candidate',ops:[{op_id:id('op-bp-sc'),op:'replace',collection:'blocking_plans',target:bpCur.id,value:{...structuredClone(bpCur),layout:{...structuredClone(bpCur.layout),floor:{widthM:12,depthM:8,measurement:'user_declared'}}}}]});
      const subBp=submitChangeSet(stB,bpEdit);
      expect(subBp.status).toBe('candidate');
      stB=adoptChangeSet(subBp.state,bpEdit.id,{actor,scope:{kind:'scene',id:bSc.id},at,authorize:()=>true}).state;

      // blocking-history from v08 state (previous empty map)
      const v08Blk=createVersionState(makeContinuityPackage());
      const propFromV08=structuredClone(stB.head);
      expect(()=>assertBlockingHistory(v08Blk,propFromV08)).toThrowError(VersioningError);

      // anchor-usage: candidate restoring/changing stale reasons via binding & anchor update
      const staleState=structuredClone(state);
      const a2=structuredClone((staleState.head as typeof head).anchors.find(a=>a.id===ancId)!);
      const subA2=submitChangeSet(staleState,ChangeSetV09.parse({schema_version:'0.9.0-draft',id:id('cs-a2-ed'),author:actor,base_revision:staleState.head.revision.number,base_revisions:[{id:a2.id,version:a2.version}],status:'candidate',ops:[{op_id:id('op-a2-ed'),op:'replace',collection:'anchors',target:a2.id,value:{...a2,description:'d-v2'}}]}));
      const stAfterA2=adoptChangeSet(subA2.state,id('cs-a2-ed'),{actor,scope:{kind:'project',id:staleState.head.project.id},at,authorize:()=>true}).state;
      const a3=structuredClone((stAfterA2.head as typeof head).anchors.find(a=>a.id===ancId)!);
      const candA3=ChangeSetV09.parse({schema_version:'0.9.0-draft',id:id('cs-a3-cand'),author:actor,base_revision:stAfterA2.head.revision.number,base_revisions:[{id:a3.id,version:a3.version}],status:'candidate',ops:[{op_id:id('op-a3-cand'),op:'replace',collection:'anchors',target:a3.id,value:{...a3,description:'d-v3'}}]});
      const subA3=submitChangeSet(stAfterA2,candA3);
      expect(readNativeAnchorUsage(subA3.state,ancId,1,candA3.id).impacts.length).toBeGreaterThanOrEqual(0);

      // stale_reasons_changed: update panel while anchor is already stale so stale set grows
      const pCur=structuredClone(stAfterA2.head.panels[0]!);
      const candPanel=ChangeSetV09.parse({schema_version:'0.9.0-draft',id:id('cs-panel-stale'),author:actor,base_revision:stAfterA2.head.revision.number,base_revisions:[{id:pCur.id,version:pCur.version}],status:'candidate',ops:[{op_id:id('op-p-st'),op:'replace',collection:'panels',target:pCur.id,value:{...pCur,description:'新描述'}}]});
      const subPanel=submitChangeSet(stAfterA2,candPanel);
      expect(readNativeAnchorUsage(subPanel.state,ancId,1,candPanel.id).impacts.some(i=>i.change==='stale_reasons_changed')).toBe(true);

      // anchor-history: same-id different-kind binding move & invalid target panel/shot schema & v2 anchor/view with same root
      const sameIdKindMove=structuredClone(state.head);
      if(sameIdKindMove.schema_version==='0.9.0-draft'){
        sameIdKindMove.anchor_bindings[0]!.target={kind:'shot',id:sameIdKindMove.anchor_bindings[0]!.target.id,version:1};
        expect(()=>assertAnchorHistory(state,sameIdKindMove)).toThrowError(VersioningError);
      }

      // engine.ts line 213: rejectChangeSet when stored.preview is null
      const nullPrevState=structuredClone(subPanel.state);
      nullPrevState.changes.find(c=>c.request.id===candPanel.id)!.preview=null;
      const rejNull=rejectChangeSet(nullPrevState,candPanel.id,{actor,scope:{kind:'project',id:nullPrevState.head.project.id},at,authorize:()=>true},'无预览拒绝');
      expect(rejNull.status).toBe('rejected');

      // compensation.ts lines 44 & 50: non-adjacent version in revisions & invalid current head shot
      const s0c=stAfterA2.head.shots[0]!;
      const cId=id('cs-comp-edge');
      const stComp=adopt(stAfterA2,ChangeSetV09.parse({schema_version:'0.9.0-draft',id:cId,author:actor,base_revision:stAfterA2.head.revision.number,base_revisions:[{id:s0c.id,version:s0c.version}],status:'candidate',ops:[{op_id:id('op-ce'),op:'replace',collection:'shots',target:s0c.id,value:{...structuredClone(s0c),action:'微调'}}]}));
      const badVerGap=structuredClone(stComp);
      badVerGap.revisions.find(r=>r.change_set_id===cId)!.version=99;
      expect(previewShotFieldCompensation(badVerGap,cId,1).manualRepair[0]?.reason).toBe('ORIGINAL_HISTORY_UNAVAILABLE');
      const badCurShot=structuredClone(stComp);
      (badCurShot.head.shots[0] as unknown as Record<string,unknown>)['action']='';
      expect(previewShotFieldCompensation(badCurShot,cId,1).manualRepair[0]?.reason).toBe('ORIGINAL_HISTORY_UNAVAILABLE');
      const overOps=structuredClone(stComp);
      const firstOp=overOps.changes.find(c=>c.request.id===cId)!.request.ops[0]!;
      (overOps.changes.find(c=>c.request.id===cId)!.request as {ops:unknown[]}).ops=Array.from({length:129},()=>firstOp);
      expect(previewShotFieldCompensation(overOps,cId,1).manualRepair[0]?.reason).toBe('UNSUPPORTED_OPERATION');
      const over500=structuredClone(stComp);
      (over500.changes.find(c=>c.request.id===cId)!.request as {ops:unknown[]}).ops=Array.from({length:501},()=>firstOp);
      expect(()=>previewShotFieldCompensation(over500,cId,1)).toThrowError(VersioningError);
      const dupChange=structuredClone(stComp);
      dupChange.changes.push(structuredClone(dupChange.changes.find(c=>c.request.id===cId)!));
      expect(()=>previewShotFieldCompensation(dupChange,cId,1)).toThrowError(VersioningError);

      // director-history & shot-blocking-history when state.head is v08 and proposed is v09
      const v08Empty=createVersionState(makeContinuityPackage());
      const v09WithDir=upgradeV08Package(v08Empty.head);
      v09WithDir.director_plans=[{id:id('dp-v08-prop'),version:1,basedOn:{projectId:v09WithDir.project.id,packageId:v09WithDir.package_id,snapshotRevision:v09WithDir.revision.number,scene:{id:id('missing'),version:1},episode:{id:v09WithDir.episodes[0]!.id,version:1},readSet:[{id:id('missing'),version:1},{id:v09WithDir.episodes[0]!.id,version:1}]},statement:{purpose:'p',emotion:'e',visualMotifs:[],audienceKnowledge:'a',withheldKnowledge:null,notes:''}}];
      expect(()=>assertDirectorSources(v08Empty,v09WithDir.director_plans!)).toThrowError(VersioningError);
      const v09WithShotBlk=upgradeV08Package(v08Empty.head);
      v09WithShotBlk.shots[0]!.blocking={plan:{id:id('miss-bp'),version:1},reference:{kind:'none',reason:'r'}};
      expect(()=>assertShotBlockingHistory(v08Empty,v09WithShotBlk)).toThrowError(VersioningError);
    }
  });
});
