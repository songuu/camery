import {describe,expect,it} from 'vitest';
import {makeContinuityPackage} from '../../ir/test/continuity-ledger-fixture.js';
import {fixtureId} from '../../ir/test/fixtures.js';
import {analyzeShootability,emptyShootabilityAssumptions,selectShootabilityInventory,SHOOTABILITY_COST_KINDS,ShootabilityError} from '../src/shootability.js';

describe('shootability analysis',()=>{
  it('selects project and episode scoped inventory and rejects invalid or unknown scopes',()=>{
    const head=makeContinuityPackage();
    const projectInv=selectShootabilityInventory(head,{kind:'project'});
    expect(projectInv.episodes.length).toBe(head.episodes.length);
    expect(projectInv.scenes.length).toBe(head.scenes.length);
    expect(projectInv.characters.length).toBe(head.characters.length);
    expect(projectInv.locations.length).toBe(head.locations.length);
    expect(projectInv.appearances.length).toBe(head.appearances.length);

    const epId=head.episodes[0]!.id;
    const epInv=selectShootabilityInventory(head,{kind:'episode',episodeId:epId});
    expect(epInv.episodes.map(e=>e.id)).toEqual([epId]);

    expect(()=>selectShootabilityInventory(head,{kind:'episode',episodeId:'bad'} as never)).toThrowError(ShootabilityError);
    try{selectShootabilityInventory(head,{kind:'episode',episodeId:fixtureId('missing-ep')});}
    catch(err){expect(err).toBeInstanceOf(ShootabilityError);expect((err as ShootabilityError).code).toBe('NOT_FOUND');}
  });

  it('detects all 8 lexical risk categories across title and script_text and estimates complete budgets',()=>{
    const head=makeContinuityPackage();
    const scene=head.scenes[0]!;
    const scene2=structuredClone(scene);
    scene.title='夜景追车与水下逃生';
    scene.script_text='火灾人群马群儿童瞬移同时出现。';
    scene.location_id=head.locations[0]?.id??null;
    scene2.id=fixtureId('shoot-scene-2');
    scene2.title='普通日景';
    scene2.script_text='两位角色在室内交谈。';
    scene2.location_id=head.locations[0]?.id??null;
    head.scenes=[scene,scene2];

    const assumptions={
      currency:'CNY' as const,
      note:'完整立项单价',
      plannedSceneCount:null,
      plannedRiskSceneCount:null,
      rates:SHOOTABILITY_COST_KINDS.map((kind,idx)=>({kind,included:true,lowMinor:(idx+1)*100,highMinor:(idx+1)*200})),
    };
    const report=analyzeShootability(head,{kind:'project'},assumptions);
    expect(report.coverage).toBe('scripted');
    expect(report.issues).toHaveLength(8);
    expect(report.issues.filter(i=>i.path==='/title').map(i=>i.category)).toEqual(expect.arrayContaining(['night','water','stunt']));
    expect(report.issues.filter(i=>i.path==='/script_text').map(i=>i.category)).toEqual(expect.arrayContaining(['fire','crowd','animal','child','effects']));
    expect(report.inventory.highRiskScenes).toBe(1);
    expect(report.budget.status).toBe('estimated');
    expect(report.budget.missing).toEqual([]);
    expect(report.budget.total).not.toBeNull();
    expect(report.budget.total!.lowMinor).toBeLessThanOrEqual(report.budget.total!.highMinor);
  });

  it('handles outline_only, empty coverage, missing locations, excluded rates, and partial user_plan assumptions',()=>{
    const head=makeContinuityPackage();
    head.scenes=[];
    const outlineReport=analyzeShootability(head,{kind:'project'},{
      currency:'USD',
      note:'仅大纲阶段',
      plannedSceneCount:10,
      plannedRiskSceneCount:2,
      rates:[
        {kind:'scene',included:true,lowMinor:100,highMinor:200},
        {kind:'character',included:false,lowMinor:null,highMinor:null},
        {kind:'location',included:false,lowMinor:null,highMinor:null},
        {kind:'appearance',included:false,lowMinor:null,highMinor:null},
        {kind:'risk',included:true,lowMinor:50,highMinor:80},
      ],
    });
    expect(outlineReport.coverage).toBe('outline_only');
    expect(outlineReport.budget.status).toBe('estimated');
    expect(outlineReport.budget.lines.find(l=>l.kind==='scene')?.quantityBasis).toBe('user_plan');
    expect(outlineReport.budget.lines.find(l=>l.kind==='risk')?.subtotal).toEqual({lowMinor:100,highMinor:160});
    expect(outlineReport.budget.total).toEqual({lowMinor:1100,highMinor:2160});
    expect(outlineReport.limitations.some(t=>t.includes('正式场景尚未形成'))).toBe(true);

    // No included rates -> incomplete budget, null total
    const noIncluded=analyzeShootability(head,{kind:'project'},{
      ...emptyShootabilityAssumptions(),
      rates:SHOOTABILITY_COST_KINDS.map(kind=>({kind,included:false,lowMinor:null,highMinor:null})),
    });
    expect(noIncluded.budget.status).toBe('incomplete');
    expect(noIncluded.budget.total).toBeNull();

    // Empty coverage (no scenes and no outline plans)
    const emptyHead=makeContinuityPackage();
    emptyHead.scenes=[];
    if('outline_episode_plans' in emptyHead)emptyHead.outline_episode_plans=[];
    const emptyReport=analyzeShootability(emptyHead,{kind:'project'});
    expect(emptyReport.coverage).toBe('empty');
    expect(emptyReport.budget.status).toBe('incomplete');
    expect(emptyReport.budget.missing.length).toBeGreaterThan(0);

    // Scene without location -> location quantity null & limitation appended
    const noLocHead=makeContinuityPackage();
    noLocHead.scenes[0]!.location_id=null;
    const noLocReport=analyzeShootability(noLocHead,{kind:'project'});
    expect(noLocReport.inventory.scenesWithoutLocation).toBeGreaterThan(0);
    expect(noLocReport.budget.lines.find(l=>l.kind==='location')?.quantity).toBeNull();
    expect(noLocReport.limitations.some(t=>t.includes('未关联场地'))).toBe(true);

    // Episode-scoped inventory with appearances via scene_ids, outline_only episode, and omitted rates in assumptions
    const epHead=makeContinuityPackage();
    const ep1=epHead.episodes[0]!.id;
    epHead.appearances[0]!.scene_ids=[epHead.scenes[0]!.id];
    epHead.scenes[0]!.title='夜景';
    const epScene2=structuredClone(epHead.scenes[0]!);
    epScene2.id=fixtureId('ep-scene-dup');
    epScene2.title='夜景';
    epHead.scenes.push(epScene2);
    const epRep=analyzeShootability(epHead,{kind:'episode',episodeId:ep1},{
      currency:'CNY',note:'',plannedSceneCount:null,plannedRiskSceneCount:null,
      rates:[{kind:'scene',included:true,lowMinor:10,highMinor:20}],
    });
    expect(epRep.inventory.appearances).toBeGreaterThanOrEqual(1);
    expect(epRep.budget.status).toBe('incomplete');

    // Episode-scoped outline_only with zero characters/locations/appearances
    const epOutlineOnly=makeContinuityPackage();
    epOutlineOnly.scenes=[];
    epOutlineOnly.characters=[];
    epOutlineOnly.locations=[];
    epOutlineOnly.appearances=[];
    const epOutRep=analyzeShootability(epOutlineOnly,{kind:'episode',episodeId:epOutlineOnly.episodes[0]!.id});
    expect(epOutRep.coverage).toBe('outline_only');
    expect(epOutRep.budget.lines.find(l=>l.kind==='character')?.quantity).toBeNull();
  });

  it('rejects invalid input and numeric overflow with ShootabilityError',()=>{
    const head=makeContinuityPackage();
    expect(()=>analyzeShootability(head,{kind:'project'},{currency:'EUR'} as never)).toThrowError(ShootabilityError);

    // Overflow in multiply
    head.scenes=[];
    expect(()=>analyzeShootability(head,{kind:'project'},{
      currency:'CNY',
      note:'',
      plannedSceneCount:100_000,
      plannedRiskSceneCount:0,
      rates:[{kind:'scene',included:true,lowMinor:Number.MAX_SAFE_INTEGER,highMinor:Number.MAX_SAFE_INTEGER}],
    })).toThrowError(ShootabilityError);

    // Overflow in sum
    expect(()=>analyzeShootability(head,{kind:'project'},{
      currency:'CNY',
      note:'',
      plannedSceneCount:1,
      plannedRiskSceneCount:1,
      rates:[
        {kind:'scene',included:true,lowMinor:Number.MAX_SAFE_INTEGER,highMinor:Number.MAX_SAFE_INTEGER},
        {kind:'character',included:false,lowMinor:null,highMinor:null},
        {kind:'location',included:false,lowMinor:null,highMinor:null},
        {kind:'appearance',included:false,lowMinor:null,highMinor:null},
        {kind:'risk',included:true,lowMinor:1,highMinor:1},
      ],
    })).toThrowError(ShootabilityError);
  });
});
