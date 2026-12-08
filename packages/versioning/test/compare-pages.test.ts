import {describe,expect,it,vi} from 'vitest';
import {compareVersionSnapshotPage,compareVersionSnapshots,createVersionState,submitChangeSet} from '../src/index';
import type {VersionDifference,VersionDifferencePosition} from '../src/index';
import {upgradeV05Package,upgradeV06Package,upgradeV07Package,validatePackage} from '@camery/ir';
import {changeSet,deepFreeze,fixtureId as id,makePackage} from '../../ir/test/fixtures';
import {makeOutlinePackage} from '../../ir/test/outline-formal-fixture';
import {continuitySnapshot} from './continuity-fixture';

describe('complete native comparison pages',()=>{
  it('reassembles every difference of a real candidate larger than the legacy 500-object limit',()=>{
    const before=makePackage(),operations=Array.from({length:603},(_,index)=>({op:'add' as const,op_id:id('paged-panel-op-'+index),collection:'panels' as const,value:{...before.panels[0]!,id:id('paged-panel-'+index)}})),pending=submitChangeSet(createVersionState(before),changeSet(operations));
    expect(pending.issues).toEqual([]);expect(pending.status).toBe('candidate');const after=pending.state.changes[0]!.preview!;
    expect(()=>compareVersionSnapshots(before,after)).toThrow(/INPUT_LIMIT/);
    const differences:VersionDifference[]=[];let cursor:VersionDifferencePosition|undefined;
    do{const page=compareVersionSnapshotPage(before,after,{limit:73,...(cursor?{after:cursor}:{})});expect(page.total).toBe(603);expect(page.differences.length).toBeLessThanOrEqual(73);differences.push(...page.differences);cursor=page.next??undefined;}while(cursor);
    expect(differences.map(row=>[row.collection,row.id,row.kind])).toEqual(operations.map(op=>['panels',op.value.id,'add']).sort((a,b)=>a[1]!.localeCompare(b[1]!)));
    expect(new Set(differences.map(row=>row.id)).size).toBe(603);expect(differences.every(row=>row.before===null&&row.after?.['version']===1)).toBe(true);
    expect(before.panels.length).toBeLessThan(603);expect(pending.state.head).toEqual(before);
  });

  it('includes project, text locks, removals and full package metadata with lineage',()=>{
    const before=makePackage(),after=structuredClone(before);after.project.title='定稿项目';after.shots[0]!.action='核对后的动作';after.shots[0]!.version++;
    after.panels=after.panels.filter(row=>row.id!==id('p_end'));after.shot_lineage.push({from_ids:[id('previous-shot')],to_ids:[after.shots[0]!.id],revision:after.revision.number});
    after.locks.push({id:id('paged-text-lock'),version:1,target:after.lines[0]!.id,fields:['text'],owner_id:id('reviewer'),reason:'定稿锁定'});
    const page=compareVersionSnapshotPage(deepFreeze(before),deepFreeze(after),{limit:200});
    expect(page.differences.map(row=>[row.collection,row.kind])).toEqual([['locks','add'],['package_metadata','replace'],['panels','remove'],['projects','replace'],['shots','replace']]);expect(page.total).toBe(5);expect(page.next).toBeNull();
    const metadata=page.differences.find(row=>row.collection==='package_metadata')!;expect(metadata.id).toBe(before.package_id);expect(metadata.before).toEqual({schema_version:before.schema_version,package_id:before.package_id,shot_lineage:before.shot_lineage});expect(metadata.after).toEqual({...metadata.before,shot_lineage:after.shot_lineage});
    expect(page.differences.find(row=>row.collection==='projects')?.after).toEqual(after.project);
    expect(compareVersionSnapshotPage(after,before,{limit:200}).differences.map(row=>row.kind)).toEqual(['remove','replace','add','replace','replace']);
  });

  it('covers every nonempty native object collection across the newest schema without losing four-ledger objects',()=>{
    const before=upgradeV07Package(makeOutlinePackage());before.continuity_snapshots.push(continuitySnapshot(before));const after=structuredClone(before),expected:string[]=[];
    for(const [collection,rows] of Object.entries(after))if(Array.isArray(rows)&&rows.length&&rows[0]!==null&&typeof rows[0]==='object'&&'version' in rows[0]){for(const row of rows)if('version' in row){row.version++;expected.push(collection+'/'+row.id);}}
    expect(validatePackage(after).valid).toBe(true);const page=compareVersionSnapshotPage(before,after,{limit:200});expect(page.differences.map(row=>row.collection+'/'+row.id)).toEqual(expected.sort());expect(page.differences.some(row=>row.collection==='continuity_snapshots')).toBe(true);expect(page.total).toBe(expected.length);
  });

  it('returns an empty complete page for equal inputs, ignored revision markers and reordered storage',()=>{
    const before=makePackage(),after=structuredClone(before);after.panels.reverse();after.shots.reverse();after.revision={number:before.revision.number+1,status:'candidate',note:'不同的比较输入标记'};
    expect(compareVersionSnapshotPage(before,after)).toEqual({differences:[],total:0,next:null});
  });

  it('uses stable collection/id order independently of object property insertion order',()=>{
    const before=makePackage(),after=structuredClone(before);after.shots.forEach(row=>{row.action='比较后的动作';row.version++;});const canonical=compareVersionSnapshotPage(before,after,{limit:1});
    const reversed=JSON.parse(JSON.stringify(after,(_key,value:unknown)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).reverse()):value)) as typeof after;
    expect(compareVersionSnapshotPage(before,reversed,{limit:1})).toEqual(canonical);expect(canonical.next).toEqual({collection:'shots',id:canonical.differences[0]!.id});
    const remaining=compareVersionSnapshotPage(before,reversed,{after:canonical.next!,limit:1});expect(remaining.total).toBe(before.shots.length);expect(remaining.differences[0]!.id>canonical.differences[0]!.id).toBe(true);
  });

  it('clones only the returned differences and detaches their mutable nested values from the snapshots',()=>{
    const before=makePackage(),after=structuredClone(before);after.panels.push(...Array.from({length:240},(_,index)=>({...before.panels[0]!,id:id('clone-page-'+index)})));
    const clone=vi.spyOn(globalThis,'structuredClone');try{const page=compareVersionSnapshotPage(deepFreeze(before),deepFreeze(after),{limit:3});expect(clone.mock.calls.length).toBeLessThanOrEqual(6);expect(page.differences).toHaveLength(3);page.differences[0]!.after!['version']=999;expect(after.panels.every(row=>row.version===1)).toBe(true);}finally{clone.mockRestore();}
  });

  it('accepts the final real difference as a cursor and returns no following records',()=>{const before=makePackage(),after=structuredClone(before);after.project.title='唯一变化';const first=compareVersionSnapshotPage(before,after,{limit:1});expect(first.next).toBeNull();expect(compareVersionSnapshotPage(before,after,{after:{collection:'projects',id:after.project.id}})).toEqual({differences:[],total:1,next:null});});

  it.each([0,-1,201,1.5,Number.NaN,Number.POSITIVE_INFINITY,'10',null])('refuses an invalid page limit %s',limit=>{const p=makePackage();expect(()=>compareVersionSnapshotPage(p,p,{limit} as never)).toThrow(/COMPARE_PAGE|NON_JSON/);});
  it.each([null,{},[],{collection:'shots'},{collection:'shots',id:1},{collection:'shots',id:id('missing')},{collection:'panels',id:id('p_end')},{collection:'unknown',id:id('missing')},{collection:'shots',id:id('sh_1'),offset:1}].map(after=>({after})))('requires a cursor to name an actual changed row: $after',({after})=>{const p=makePackage(),next=structuredClone(p);next.project.title='仅有项目变更';expect(()=>compareVersionSnapshotPage(p,next,{after} as never)).toThrow(/COMPARE_CURSOR/);});
  it('does not accept an unchanged object identity as a cursor even when that object exists in both snapshots',()=>{const before=makePackage(),after=structuredClone(before);after.shots[0]!.action='一项差异';expect(()=>compareVersionSnapshotPage(before,after,{after:{collection:'shots',id:before.shots[1]!.id}})).toThrow(/COMPARE_CURSOR/);});
  it('captures paging options as data without executing getters or accepting hidden cursor fields',()=>{const p=makePackage();let touched=false;const limit=Object.defineProperty({},'limit',{enumerable:true,get(){touched=true;return 1;}});expect(()=>compareVersionSnapshotPage(p,p,limit)).toThrow(/COMPARE_PAGE/);const after=Object.defineProperty({collection:'projects',id:p.project.id},'limit',{value:1,enumerable:false});expect(()=>compareVersionSnapshotPage(p,p,{after})).toThrow(/COMPARE_CURSOR/);expect(touched).toBe(false);expect(()=>compareVersionSnapshotPage(p,p,{offset:1} as never)).toThrow(/COMPARE_PAGE/);});
  it.each(['project','package','schema'] as const)('refuses different %s identity before returning a page',kind=>{const before=makePackage(),after=structuredClone(before);if(kind==='project')after.project.id=id('foreign-project');if(kind==='package')after.package_id=id('foreign-package');const target=kind==='schema'?upgradeV05Package(after):after;expect(()=>compareVersionSnapshotPage(before,target)).toThrow(kind==='schema'?/COMPARE_SCHEMA/:/COMPARE_IDENTITY/);});
  it.each(['invalid-json','malformed','bad-reference','duplicate-id'] as const)('validates the complete native snapshot: %s',kind=>{const before=makePackage(),after=structuredClone(before);if(kind==='bad-reference')after.shots[0]!.scene_id=id('missing-scene');if(kind==='duplicate-id')after.panels[0]!.id=after.shots[0]!.id;const broken=kind==='invalid-json'?{...after,project:{...after.project,title:undefined}}:kind==='malformed'?{...after,revision:{number:0,status:'candidate',note:null}}:after;expect(()=>compareVersionSnapshotPage(before,broken as never)).toThrow(kind==='invalid-json'?/NON_JSON/:/INVALID_SNAPSHOT/);});
  it('preserves the legacy API metadata rejection and limit after the new API handles those complete inputs',()=>{const before=upgradeV06Package(upgradeV05Package(makePackage())),after=structuredClone(before);after.shot_lineage.push({from_ids:[id('lineage-origin')],to_ids:[after.shots[0]!.id],revision:after.revision.number});expect(compareVersionSnapshotPage(before,after).total).toBe(1);expect(()=>compareVersionSnapshots(before,after)).toThrow(/COMPARE_UNSUPPORTED/);});
});
