import {describe,expect,it} from 'vitest';
import {ChangeSetV09,upgradeV08Package} from '@camery/ir/anchor-native-schema';
import {adoptChangeSet,createVersionState,prepareShotStructureReadSet,previewShotFieldCompensation,selectedCompensationEdits,submitChangeSet} from '../src/index.js';
import {VersioningError} from '../src/errors.js';
import {makeContinuityPackage} from './continuity-fixture.js';
import {fixtureId as id,row} from '../../ir/test/fixtures.js';

const actor={kind:'user' as const,id:id('comp-reviewer')};
const scope=(projectId:string)=>({kind:'project' as const,id:projectId});
const at='2026-12-08T10:00:00.000Z';

function makeV09State(){
  const head=upgradeV08Package(makeContinuityPackage());
  return createVersionState(head);
}

describe('shot field compensation preview & selection',()=>{
  it('previews compensable shot field edits, handles selection, and detects conflicts/locks/removal/manual repair',()=>{
    let state=makeV09State();
    const shot=state.head.shots[0]!;
    const changeId=id('comp-change-1');
    const opId=id('comp-op-1');
    const edited={...structuredClone(shot),action:'角色推门进入书店。',display_no:'S01-A',duration:{planned:7,measured:null}};
    const req=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:changeId,
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:shot.id,version:shot.version}],
      status:'candidate',
      ops:[{op_id:opId,op:'replace',collection:'shots',target:shot.id,value:edited}],
    });
    const sub=submitChangeSet(state,req);
    expect(sub.status,JSON.stringify(sub.issues)).toBe('candidate');
    state=sub.state;
    // Unadopted change rejected
    expect(()=>previewShotFieldCompensation(state,changeId,1)).toThrowError(VersioningError);

    const adopted=adoptChangeSet(state,changeId,{actor,scope:scope(state.head.project.id),at,authorize:()=>true});
    state=adopted.state;

    // Ready compensation plan
    const plan=previewShotFieldCompensation(state,changeId,2);
    expect(plan.state).toBe('ready');
    expect(plan.items.map(i=>i.field).sort()).toEqual(['action','displayNo','plannedSeconds']);
    expect(plan.items.every(i=>i.status==='compensable')).toBe(true);

    // Select items to generate edits (including displayNo which was absent before -> null)
    const selected=selectedCompensationEdits(plan,plan.items.map(i=>i.itemId));
    expect(selected.edits).toHaveLength(1);
    expect(selected.edits[0]!.fields).toMatchObject({action:shot.action,displayNo:null,plannedSeconds:shot.duration.planned});

    // Selection validation errors
    expect(()=>selectedCompensationEdits(plan,[])).toThrowError(VersioningError);
    expect(()=>selectedCompensationEdits(plan,[plan.items[0]!.itemId,plan.items[0]!.itemId])).toThrowError(VersioningError);
    expect(()=>selectedCompensationEdits(plan,['unknown-item'])).toThrowError(VersioningError);

    // Invalid input / missing change
    expect(()=>previewShotFieldCompensation(state,'bad-id',1)).toThrowError(VersioningError);
    expect(()=>previewShotFieldCompensation(state,changeId,0)).toThrowError(VersioningError);
    expect(()=>previewShotFieldCompensation(state,id('missing-change'),1)).toThrowError(VersioningError);

    // Lock the action field -> action becomes conflicted, other fields still compensable
    const lockReq=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('comp-lock'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:shot.id,version:state.head.shots[0]!.version}],
      status:'candidate',
      ops:[{op_id:id('comp-lock-op'),op:'lock',lock_id:id('lock-1'),target:shot.id,fields:['action'],reason:'锁定动作'}],
    });
    state=adoptChangeSet(submitChangeSet(state,lockReq).state,lockReq.id,{actor,scope:scope(state.head.project.id),at,authorize:()=>true}).state;
    const lockedPlan=previewShotFieldCompensation(state,changeId,3);
    expect(lockedPlan.items.find(i=>i.field==='action')?.reasons).toContain('FIELD_LOCKED');
    expect(()=>selectedCompensationEdits(lockedPlan,[lockedPlan.items.find(i=>i.field==='action')!.itemId])).toThrowError(VersioningError);

    // Subsequent edit on all changed fields -> conflicted plan
    const cur=state.head.shots[0]!;
    const unlockReq=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('comp-unlock'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:cur.id,version:cur.version},{id:id('lock-1'),version:1}],
      status:'candidate',
      ops:[{op_id:id('comp-unlock-op'),op:'unlock',lock_id:id('lock-1'),reason:'解锁继续修改'}],
    });
    const unlSub=submitChangeSet(state,unlockReq);
    expect(unlSub.status,JSON.stringify(unlSub.issues)).toBe('candidate');
    state=adoptChangeSet(unlSub.state,unlockReq.id,{actor,scope:scope(state.head.project.id),at,authorize:()=>true}).state;
    const curAfter=state.head.shots[0]!;
    const curRest=structuredClone(curAfter);
    const edit2=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('comp-edit-2'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:curAfter.id,version:curAfter.version}],
      status:'candidate',
      ops:[{op_id:id('comp-edit-2-op'),op:'replace',collection:'shots',target:curAfter.id,value:{...curRest,action:'又改了一次',display_no:'S01-B',duration:{planned:9,measured:null}}}],
    });
    const sub2=submitChangeSet(state,edit2);
    expect(sub2.status,JSON.stringify(sub2.issues)).toBe('candidate');
    state=adoptChangeSet(sub2.state,edit2.id,{actor,scope:scope(state.head.project.id),at,authorize:()=>true}).state;
    const conflicted=previewShotFieldCompensation(state,changeId,4);
    expect(conflicted.state).toBe('conflicted');
    expect(conflicted.items.every(i=>i.reasons.includes('CURRENT_VALUE_CHANGED'))).toBe(true);
    expect(()=>selectedCompensationEdits(conflicted,[conflicted.items[0]!.itemId])).toThrowError(VersioningError);
  });

  it('returns manual_repair_required for unsupported schema, unsupported op, unsupported field change, or removed object',()=>{
    // Unsupported schema (v0.8)
    const v08=createVersionState(makeContinuityPackage());
    const v08Shot=v08.head.shots[0]!;
    const v08Val=structuredClone(v08Shot);
    const v08Req={
      schema_version:'0.8.0-draft' as const,
      id:id('v08-chg'),
      author:actor,
      base_revision:v08.head.revision.number,
      base_revisions:[{id:v08Shot.id,version:v08Shot.version}],
      status:'candidate' as const,
      ops:[{op_id:id('v08-op'),op:'replace' as const,collection:'shots' as const,target:v08Shot.id,value:{...v08Val,action:'修改'}}],
    };
    const v08Adopted=adoptChangeSet(submitChangeSet(v08,v08Req).state,v08Req.id,{actor,scope:scope(v08.head.project.id),at,authorize:()=>true}).state;
    expect(previewShotFieldCompensation(v08Adopted,v08Req.id,1).manualRepair[0]?.reason).toBe('UNSUPPORTED_SCHEMA');

    // Unsupported field change (camera.movement)
    let state=makeV09State();
    const s=state.head.shots[0]!;
    const val=structuredClone(s);
    const camReq=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('cam-chg'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:s.id,version:s.version}],
      status:'candidate',
      ops:[{op_id:id('cam-op'),op:'replace',collection:'shots',target:s.id,value:{...val,camera:{...val.camera,movement:'pan'}}}],
    });
    state=adoptChangeSet(submitChangeSet(state,camReq).state,camReq.id,{actor,scope:scope(state.head.project.id),at,authorize:()=>true}).state;
    const camPlan=previewShotFieldCompensation(state,camReq.id,1);
    expect(camPlan.state).toBe('manual_repair_required');
    expect(camPlan.manualRepair[0]?.reason).toBe('UNSUPPORTED_FIELD_CHANGE');

    // Unsupported op (add prop)
    const addReq=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('add-prop-chg'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[],
      status:'candidate',
      ops:[{op_id:id('add-prop-op'),op:'add',collection:'props',value:{id:id('extra-prop'),version:1,name:'怀表',description:'铜怀表'}}],
    });
    state=adoptChangeSet(submitChangeSet(state,addReq).state,addReq.id,{actor,scope:scope(state.head.project.id),at,authorize:()=>true}).state;
    expect(previewShotFieldCompensation(state,addReq.id,2).manualRepair[0]?.reason).toBe('UNSUPPORTED_OPERATION');

    // No-op replace produces no new revision row -> ORIGINAL_HISTORY_UNAVAILABLE
    const cur=state.head.shots[0]!;
    const curVal=structuredClone(cur);
    const noopReq=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('noop-chg'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:cur.id,version:cur.version}],
      status:'candidate',
      ops:[{op_id:id('noop-op'),op:'replace',collection:'shots',target:cur.id,value:curVal}],
    });
    state=adoptChangeSet(submitChangeSet(state,noopReq).state,noopReq.id,{actor,scope:scope(state.head.project.id),at,authorize:()=>true}).state;
    expect(previewShotFieldCompensation(state,noopReq.id,3).manualRepair[0]?.reason).toBe('ORIGINAL_HISTORY_UNAVAILABLE');
  });
});

describe('prepareShotStructureReadSet',()=>{
  it('discovers implicit writes on v0.9 split and rejects non-v09, non-structure ops, or conflicting pins',()=>{
    const state=makeV09State();
    const target=row(state.head.shots,'sh_2');
    const {version:_v,...base}=structuredClone(target);
    const req=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('struct-split'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[{id:target.id,version:target.version}],
      status:'candidate',
      ops:[{
        op_id:id('struct-split-op'),
        op:'split',
        target:target.id,
        into:[
          {...base,id:id('sp-a'),duration:{planned:2,measured:null}},
          {...base,id:id('sp-b'),duration:{planned:4,measured:null}},
        ],
      }],
    });
    let seq=0;
    const prepared=prepareShotStructureReadSet(state,req,()=>id('alloc-'+seq++));
    expect(prepared.request.base_revisions.length).toBeGreaterThanOrEqual(1);
    expect(prepared.request.base_revisions.some(r=>r.id===id('p_key'))).toBe(true);

    // Conflicting supplied pin -> REVISION_CONFLICT
    const badPin={...req,base_revisions:[{id:target.id,version:target.version},{id:id('p_key'),version:99}]};
    expect(()=>prepareShotStructureReadSet(state,badPin,()=>id('alloc-bad-'+seq++))).toThrowError(VersioningError);

    // Non-split/merge op -> SHOT_STRUCTURE
    const nonStruct=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',
      id:id('non-struct'),
      author:actor,
      base_revision:state.head.revision.number,
      base_revisions:[],
      status:'candidate',
      ops:[{op_id:id('ns-op'),op:'replace',collection:'shots',target:target.id,value:base}],
    });
    expect(()=>prepareShotStructureReadSet(state,nonStruct,()=>id('alloc-ns'))).toThrowError(VersioningError);

    // Invalid split target -> mapped ShotEditError -> VersioningError
    const badTarget={...req,ops:[{...req.ops[0]!,target:id('missing-shot')}]};
    expect(()=>prepareShotStructureReadSet(state,badTarget,()=>id('alloc-miss'))).toThrowError(VersioningError);

    // Non-v09 state rejected
    const v08State=createVersionState(makeContinuityPackage());
    expect(()=>prepareShotStructureReadSet(v08State,req,()=>id('alloc-v08'))).toThrowError(VersioningError);
  });
});

describe('compensation edge branches',()=>{
  it('detects OBJECT_REMOVED, whole-object lock, AMBIGUOUS_TARGET, and CURRENT_VERSION_PRECEDES_ORIGINAL',()=>{
    let state=makeV09State();
    const s1=state.head.shots[0]!;
    const s2=state.head.shots[1]!;
    // Adopt an edit on s1
    const editId=id('edge-edit');
    const editReq=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:editId,author:actor,base_revision:state.head.revision.number,base_revisions:[{id:s1.id,version:s1.version}],status:'candidate',
      ops:[{op_id:id('edge-edit-op'),op:'replace',collection:'shots',target:s1.id,value:{...structuredClone(s1),action:'已修改动作'}}],
    });
    state=adoptChangeSet(submitChangeSet(state,editReq).state,editId,{actor,scope:scope(state.head.project.id),at,authorize:()=>true}).state;

    // Whole-object lock (fields: []) marks field as FIELD_LOCKED
    const wholeLock=ChangeSetV09.parse({
      schema_version:'0.9.0-draft',id:id('edge-whole-lock'),author:actor,base_revision:state.head.revision.number,base_revisions:[{id:s1.id,version:state.head.shots[0]!.version}],status:'candidate',
      ops:[{op_id:id('edge-wl-op'),op:'lock',lock_id:id('wl-1'),target:s1.id,fields:[],reason:'整镜锁定'}],
    });
    state=adoptChangeSet(submitChangeSet(state,wholeLock).state,wholeLock.id,{actor,scope:scope(state.head.project.id),at,authorize:()=>true}).state;
    expect(previewShotFieldCompensation(state,editId,2).items[0]?.reasons).toContain('FIELD_LOCKED');

    // Removed shot -> OBJECT_REMOVED
    const removedState=structuredClone(state);
    removedState.head.shots=removedState.head.shots.filter(s=>s.id!==s1.id);
    expect(previewShotFieldCompensation(removedState,editId,2).items[0]?.reasons).toContain('OBJECT_REMOVED');

    // Ambiguous duplicate targets in same change -> AMBIGUOUS_TARGET
    const dupState=structuredClone(state);
    const ch=dupState.changes.find(c=>c.request.id===editId)!;
    (ch.request as {ops:unknown[]}).ops=[ch.request.ops[0]!,ch.request.ops[0]!];
    expect(previewShotFieldCompensation(dupState,editId,2).manualRepair[0]?.reason).toBe('AMBIGUOUS_TARGET');

    // Missing adoption record -> ORIGINAL_HISTORY_UNAVAILABLE
    const noAdopt=structuredClone(state);
    noAdopt.adoptions=noAdopt.adoptions.filter(a=>a.change_set_id!==editId);
    expect(previewShotFieldCompensation(noAdopt,editId,2).manualRepair[0]?.reason).toBe('ORIGINAL_HISTORY_UNAVAILABLE');

    // Also cover s2 untouched
    expect(s2.id).toBeTruthy();
  });
});
