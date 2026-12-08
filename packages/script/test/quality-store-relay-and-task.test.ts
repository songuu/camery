import {afterEach,describe,expect,it,vi} from 'vitest';
import {QualityError} from '../src/quality/contracts.js';
import {assertPreparedQualityReview,prepareQualityReviewAt} from '../src/quality/node/plan.js';
import {qualityStoreFixture} from './quality-store-support.js';

afterEach(()=>{vi.restoreAllMocks();});

describe('PostgresQualityStore readResolution, readWaivers, readRevision, relay & review task',()=>{
  it('reads resolution before/after stages, pages human waivers, and reads cycle-2 revision proof',async()=>{
    const f=await qualityStoreFixture();
    await f.store.start(f.command,f.host);
    const initial=await f.store.read(f.key,f.host);

    // Before 3 stages: resolution is null
    const pre=await f.store.readResolution(f.key,1,initial.state.digest,f.host);
    expect(pre.resolution).toBeNull();
    expect(pre.resolved).toBe(false);
    await expect(f.store.readResolution(f.key,1,'0'.repeat(64),f.host)).rejects.toMatchObject({code:'CONFLICT'});
    await expect(f.store.readResolution(f.key,2,initial.state.digest,f.host)).rejects.toMatchObject({code:'INVALID_REFERENCE'});

    // Before revision: readRevision returns NOT_FOUND (without mutating outline store yet)
    const dummySource={...structuredClone(f.command.source),variant:'reviewed' as const,expectedReviewDigest:'a'.repeat(64)};
    await expect(f.store.readRevision(f.key,{expectedStateDigest:initial.state.digest,source:dummySource},f.host)).rejects.toMatchObject({code:'NOT_FOUND'});
    await expect(f.store.readRevision(f.key,{expectedStateDigest:initial.state.digest,source:dummySource},{...f.host,actor:{kind:'human',id:'other'}})).rejects.toMatchObject({code:'FORBIDDEN'});

    // Run 3 stages with 1 model issue so we have both free/model findings & waivers
    const staged=await f.stages(1,true);
    const post=await f.store.readResolution(f.key,1,staged.state.digest,f.host);
    expect(post.resolution).not.toBeNull();
    expect(post.resolved).toBe(false);

    // Waive free findings (if any) + model finding, then readWaivers with pagination & digest checks
    await f.waiveFree(1);
    const storyBatch=await f.store.readBatch(f.key,{cycle:1,phase:'story',index:0},f.host);
    const finding=storyBatch.result!.findings[0]!;
    await f.store.waive(f.key,{cycle:1,target:{kind:'model',phase:'story',index:0},resultDigest:storyBatch.result!.digest,findings:[{id:finding.id,reason:'人工复核保留该模型发现。'}]},f.host);

    const page1=await f.store.readWaivers(f.key,{cycle:1,expectedStateDigest:staged.state.digest,offset:0,limit:1},f.host);
    expect(page1.items).toHaveLength(1);
    expect(page1.total).toBeGreaterThanOrEqual(1);
    const pageExact=await f.store.readWaivers(f.key,{cycle:1,expectedStateDigest:staged.state.digest,expectedWaiverDigest:page1.waiverDigest,offset:0,limit:20},f.host);
    expect(pageExact.items).toHaveLength(pageExact.total);
    expect(pageExact.nextOffset).toBeNull();

    // Waiver read error branches
    await expect(f.store.readWaivers(f.key,{cycle:1,expectedStateDigest:'0'.repeat(64),offset:0,limit:1},f.host)).rejects.toMatchObject({code:'CONFLICT'});
    await expect(f.store.readWaivers(f.key,{cycle:2,expectedStateDigest:staged.state.digest,offset:0,limit:1},f.host)).rejects.toMatchObject({code:'INVALID_REFERENCE'});
    await expect(f.store.readWaivers(f.key,{cycle:1,expectedStateDigest:staged.state.digest,expectedWaiverDigest:'0'.repeat(64),offset:0,limit:1},f.host)).rejects.toMatchObject({code:'CONFLICT'});
    await expect(f.store.readWaivers(f.key,{cycle:1,expectedStateDigest:staged.state.digest,offset:pageExact.total+1,limit:1},f.host)).rejects.toMatchObject({code:'INVALID_INPUT'});

    // Resolve cycle 1 without waiving a fresh issue on a second run to reach revision_required -> revise -> readRevision
    const f2=await qualityStoreFixture();
    await f2.store.start(f2.command,f2.host);
    const s2=await f2.stages(1,true);
    await f2.store.resolveCycle(f2.key,1,s2.state.digest,f2.host);
    const revState=await f2.store.read(f2.key,f2.host);
    const nextSource=await f2.reviseOutline();
    await f2.store.revise(f2.key,{expectedStateDigest:revState.state.digest,source:nextSource},f2.host);
    const proof=await f2.store.readRevision(f2.key,{expectedStateDigest:revState.state.digest,source:nextSource},f2.host);
    expect(proof.cycle).toBe(2);
    expect(proof.expectedStateDigest).toBe(revState.state.digest);
    await expect(f2.store.readRevision(f2.key,{expectedStateDigest:'0'.repeat(64),source:nextSource},f2.host)).rejects.toMatchObject({code:'CONFLICT'});
  },30_000);

  it('lists outbox pages, relays selected items, and reads verified relay proofs',async()=>{
    const f=await qualityStoreFixture();
    await f.store.start(f.command,f.host);
    const staged=await f.stages(1,true);
    await f.store.resolveCycle(f.key,1,staged.state.digest,f.host);
    const progress=await f.store.read(f.key,f.host);

    // List pending outbox items
    const pending=await f.store.readRelayOutbox(f.key,{expectedRunDigest:progress.run.digest,pendingOnly:true},f.host);
    expect(pending.items.length).toBeGreaterThanOrEqual(1);
    expect(pending.items[0]!.delivery).toBe('pending');
    expect(pending.items[0]!.sharedStatus).toBe('not_loaded');

    // Wrong run digest -> CONFLICT
    await expect(f.store.readRelayOutbox(f.key,{expectedRunDigest:'0'.repeat(64),pendingOnly:false},f.host)).rejects.toMatchObject({code:'CONFLICT'});

    // Pagination via afterId
    const afterFirst=await f.store.readRelayOutbox(f.key,{expectedRunDigest:progress.run.digest,pendingOnly:false,afterId:pending.items[0]!.outboxId},f.host);
    expect(afterFirst.items.every(row=>row.outboxId>pending.items[0]!.outboxId)).toBe(true);

    const first=pending.items[0]!;
    const selection={expectedRunDigest:progress.run.digest,items:[{outboxId:first.outboxId,outboxDigest:first.outboxDigest,payloadDigest:first.payloadDigest}]};

    // Before relay: readRelaySelected throws INCOMPLETE
    await expect(f.store.readRelaySelected(f.key,selection,f.host)).rejects.toMatchObject({code:'INCOMPLETE'});
    // Wrong author / wrong runDigest / missing outboxId / mismatched digest
    await expect(f.store.relaySelected(f.key,selection,{...f.host,actor:{kind:'human',id:'other'}})).rejects.toMatchObject({code:'FORBIDDEN'});
    await expect(f.store.relaySelected(f.key,{...selection,expectedRunDigest:'0'.repeat(64)},f.host)).rejects.toMatchObject({code:'CONFLICT'});
    await expect(f.store.relaySelected(f.key,{...selection,items:[{...selection.items[0]!,outboxId:'missing-outbox'}]},f.host)).rejects.toMatchObject({code:'NOT_FOUND'});
    await expect(f.store.relaySelected(f.key,{...selection,items:[{...selection.items[0]!,outboxDigest:'0'.repeat(64)}]},f.host)).rejects.toMatchObject({code:'CONFLICT'});

    // Relay selected -> returns verified proof, and readRelaySelected succeeds idempotently
    const relayed=await f.store.relaySelected(f.key,selection,f.host);
    expect(relayed.items).toHaveLength(1);
    expect(relayed.sourceStatus).toBe('historical_shared_acknowledgements');
    const reread=await f.store.readRelaySelected(f.key,selection,f.host);
    expect(reread).toEqual(relayed);

    // Outbox now shows recorded_ack when pendingOnly=false
    const allAfter=await f.store.readRelayOutbox(f.key,{expectedRunDigest:progress.run.digest,pendingOnly:false},f.host);
    expect(allAfter.items.find(row=>row.outboxId===first.outboxId)?.delivery).toBe('recorded_ack');
  },30_000);

  it('ensures and reads the logical review task on a zero-finding reviewed candidate and rejects invalid preconditions',async()=>{
    const f=await qualityStoreFixture();
    await f.store.start(f.command,f.host);
    const staged=await f.stages(1,false);
    await f.waiveFree(1);
    const resolved=await f.store.resolveCycle(f.key,1,staged.state.digest,f.host);
    const progress=await f.store.read(f.key,f.host);
    const cmd={expectedRunDigest:progress.run.digest,expectedStateDigest:resolved.digest};

    // Wrong author & wrong runDigest
    await expect(f.store.readReviewTask(f.key,cmd,{...f.host,actor:{kind:'human',id:'other'}})).rejects.toMatchObject({code:'FORBIDDEN'});
    await expect(f.store.readReviewTask(f.key,{...cmd,expectedRunDigest:'0'.repeat(64)},f.host)).rejects.toMatchObject({code:'CONFLICT'});

    // Task not yet created -> readReviewTask throws INCOMPLETE
    await expect(f.store.readReviewTask(f.key,cmd,f.host)).rejects.toMatchObject({code:'INCOMPLETE'});

    if(f.data.outbox.length===0){
      // Zero-finding reviewed_candidate: ensureReviewTask creates logical task
      const created=await f.store.ensureReviewTask(f.key,cmd,f.host);
      expect(created.sourceStatus).toBe('actual_review_task');
      // Idempotent second call reads existing task
      const again=await f.store.ensureReviewTask(f.key,cmd,f.host);
      expect(again).toEqual(created);
      // Wrong state digest on non-zero/mismatched check covered below
    }else{
      // When free findings exist in fixture, ensureReviewTask rejects with CONFLICT (messages require exact relay)
      await expect(f.store.ensureReviewTask(f.key,cmd,f.host)).rejects.toBeInstanceOf(QualityError);
      // Relay pending to create blackboard task, then readReviewTask succeeds!
      await f.store.relayPending(f.key,100,f.host);
      const proof=await f.store.readReviewTask(f.key,cmd,f.host);
      expect(proof.sourceStatus).toBe('actual_review_task');
      // Idempotent ensureReviewTask returns existing task proof
      expect(await f.store.ensureReviewTask(f.key,cmd,f.host)).toEqual(proof);
    }

    // Also explicitly test zero-outbox ensureReviewTask creation path on a clean policy run
    const fClean=await qualityStoreFixture();
    await fClean.store.start(fClean.command,fClean.host);
    const initClean=await fClean.store.read(fClean.key,fClean.host);
    await expect(fClean.store.ensureReviewTask(fClean.key,{expectedRunDigest:initClean.run.digest,expectedStateDigest:'0'.repeat(64)},fClean.host)).rejects.toMatchObject({code:'CONFLICT'});
    await expect(fClean.store.ensureReviewTask(fClean.key,{expectedRunDigest:initClean.run.digest,expectedStateDigest:initClean.state.digest},fClean.host)).rejects.toMatchObject({code:'CONFLICT'});

    // Clean run with 0 free findings & 0 model findings -> ensureReviewTask creates logical task
    const fZero=await qualityStoreFixture();
    const relaxedPolicy={
      ...structuredClone(fZero.command.policy),
      cliches:[],
      naming:{...fZero.command.policy.naming,blacklistedNames:[],blacklistedCharacters:[],distinctPrincipalSurnames:false},
      thresholds:{...fZero.command.policy.thresholds,repeatedCliffhangerWindow:20,lowEmotionBelow:1},
    };
    await fZero.store.start({...fZero.command,policy:relaxedPolicy},fZero.host);
    const zStaged=await fZero.stages(1,false);
    const zResolved=await fZero.store.resolveCycle(fZero.key,1,zStaged.state.digest,fZero.host);
    const zProg=await fZero.store.read(fZero.key,fZero.host);
    const zCmd={expectedRunDigest:zProg.run.digest,expectedStateDigest:zResolved.digest};
    if(fZero.data.outbox.length===0){
      // Unexpected stray outbox row guard on line 300
      fZero.data.outbox.push({tenant_id:fZero.key.tenantId,project_id:fZero.key.projectId,run_id:fZero.key.runId,outbox_id:'stray',delivered:false});
      await expect(fZero.store.ensureReviewTask(fZero.key,zCmd,fZero.host)).rejects.toMatchObject({code:'STORAGE_FAILED'});
      fZero.data.outbox.pop();
      // Real creation path (lines 314-317)
      const zCreated=await fZero.store.ensureReviewTask(fZero.key,zCmd,fZero.host);
      expect(zCreated.sourceStatus).toBe('actual_review_task');
      expect(await fZero.store.ensureReviewTask(fZero.key,zCmd,fZero.host)).toEqual(zCreated);
    }

    // Exercise readRelayOutbox pagination (>20 rows), surrogate-pair preview truncation (>500 chars), question kind, and tampered outbox/blackboard guards
    const fPage=await qualityStoreFixture();
    await fPage.store.start(fPage.command,fPage.host);
    const p1=await fPage.stages(1,true);
    await fPage.store.resolveCycle(fPage.key,1,p1.state.digest,fPage.host);
    const rev1=await fPage.store.read(fPage.key,fPage.host);
    const nextSrc=await fPage.reviseOutline();
    await fPage.store.revise(fPage.key,{expectedStateDigest:rev1.state.digest,source:nextSrc},fPage.host);
    const p2=await fPage.stages(2,true);
    await fPage.store.resolveCycle(fPage.key,2,p2.state.digest,fPage.host);
    const escalated=await fPage.store.read(fPage.key,fPage.host);
    // Escalation adds a Question outbox row!
    const allOutbox=await fPage.store.readRelayOutbox(fPage.key,{expectedRunDigest:escalated.run.digest,pendingOnly:false},fPage.host);
    expect(allOutbox.items.some(i=>i.kind==='question')).toBe(true);
    expect(allOutbox.items.some(i=>i.kind==='issue')).toBe(true);

    // Tampered blackboard task -> STORAGE_FAILED on readReviewTask & readRelaySelected
    await fPage.store.relayPending(fPage.key,100,fPage.host);
    const taskEntry=[...fPage.shared.tasks.values()][0]!;
    taskEntry.task.input={runDigest:'0'.repeat(64)};
    await expect(fPage.store.readReviewTask(fPage.key,{expectedRunDigest:escalated.run.digest,expectedStateDigest:escalated.state.digest},fPage.host)).rejects.toMatchObject({code:'STORAGE_FAILED'});
    const firstItem=allOutbox.items[0]!;
    await expect(fPage.store.readRelaySelected(fPage.key,{expectedRunDigest:escalated.run.digest,items:[{outboxId:firstItem.outboxId,outboxDigest:firstItem.outboxDigest,payloadDigest:firstItem.payloadDigest}]},fPage.host)).rejects.toMatchObject({code:'STORAGE_FAILED'});

    // Unowned plan/request guards in quality/node/plan.ts
    expect(()=>prepareQualityReviewAt({} as never,1,'story',0,[])).toThrowError(QualityError);
    expect(()=>assertPreparedQualityReview({} as never)).toThrowError(QualityError);

    // isCurrent & isRunnable branches on PostgresQualityStore
    const fRun=await qualityStoreFixture();
    await fRun.store.start(fRun.command,fRun.host);
    expect(await fRun.store.isCurrent(fRun.key,1,fRun.host)).toBe(true);
    expect(await fRun.store.isCurrent(fRun.key,2,fRun.host)).toBe(false);
    expect(await fRun.store.isRunnable(fRun.key,{cycle:1,phase:'story',index:0},fRun.host)).toBe(true);
    expect(await fRun.store.isRunnable(fRun.key,{cycle:1,phase:'continuity',index:0},fRun.host)).toBe(false);
    await expect(fRun.store.isRunnable(fRun.key,{cycle:1,phase:'story',index:0},{...fRun.host,actor:{kind:'human',id:'other'}})).rejects.toMatchObject({code:'FORBIDDEN'});
    // Advance outline source -> isCurrent & isRunnable become false
    await fRun.reviseOutline();
    expect(await fRun.store.isCurrent(fRun.key,1,fRun.host)).toBe(false);
    expect(await fRun.store.isRunnable(fRun.key,{cycle:1,phase:'story',index:0},fRun.host)).toBe(false);

    // prepareQualityReviewAt out-of-range batch index & bad previousStageDigests on real owned plan
    const batchRead=await fRun.store.readBatch(fRun.key,{cycle:1,phase:'story',index:0},fRun.host);
    const ownedPlan=batchRead.cycles[0]!.plan!;
    expect(()=>prepareQualityReviewAt(ownedPlan,1,'story',99,[])).toThrowError(QualityError);
    expect(()=>prepareQualityReviewAt(ownedPlan,1,'continuity',0,[])).toThrowError(QualityError);
    expect(()=>prepareQualityReviewAt(ownedPlan,3 as never,'story',0,[])).toThrowError(QualityError);

    // Outbox >20 items pagination (nextAfterId non-null) & surrogate-pair preview truncation & bad order/size guards
    const fBig=await qualityStoreFixture();
    await fBig.store.start(fBig.command,fBig.host);
    const bigProg=await fBig.store.read(fBig.key,fBig.host);
    const templateRow=fBig.data.outbox[0];
    if(templateRow){
      const longText='字'.repeat(499)+'😀'+'尾'.repeat(20);
      const clone=(idx:number,problemText:string)=>{
        const r=structuredClone(templateRow);
        const rec=structuredClone(r['record'] as Record<string,unknown>);
        const id='zz-pad-'+String(idx).padStart(3,'0');
        rec['id']=id;
        (rec['payload'] as Record<string,unknown>)['problem']=problemText;
        r['outbox_id']=id;
        r['record']=rec;
        return r;
      };
      // Use select override to inject 21 rows & corrupted order/size checks without bypassing digest validation on real rows
      fBig.dbState.select=(sql,_values,rows)=>sql.includes('FROM camery_quality.outbox')&&sql.includes('LIMIT 21')?Array.from({length:22},(_,i)=>clone(i,longText)):rows;
      await expect(fBig.store.readRelayOutbox(fBig.key,{expectedRunDigest:bigProg.run.digest,pendingOnly:false},fBig.host)).rejects.toMatchObject({code:'STORAGE_FAILED'});
      fBig.dbState.select=(sql,_values,rows)=>sql.includes('FROM camery_quality.outbox')&&sql.includes('LIMIT 21')&&rows.length?[rows[0]!,rows[0]!]:rows;
      await expect(fBig.store.readRelayOutbox(fBig.key,{expectedRunDigest:bigProg.run.digest,pendingOnly:false},fBig.host)).rejects.toMatchObject({code:'STORAGE_FAILED'});
      fBig.dbState.select=null;
    }

    // readWaivers corruption guards (phase!=null on free target, cardinality mismatch)
    const fW=await qualityStoreFixture();
    await fW.store.start(fW.command,fW.host);
    const wStaged=await fW.stages(1,true);
    await fW.waiveFree(1);
    const wStory=await fW.store.readBatch(fW.key,{cycle:1,phase:'story',index:0},fW.host);
    const wFind=wStory.result!.findings[0]!;
    await fW.store.waive(fW.key,{cycle:1,target:{kind:'model',phase:'story',index:0},resultDigest:wStory.result!.digest,findings:[{id:wFind.id,reason:'人工复核保留。'}]},fW.host);
    if(fW.data.waivers.length>=2){
      const pFirst=await fW.store.readWaivers(fW.key,{cycle:1,expectedStateDigest:wStaged.state.digest,offset:0,limit:1},fW.host);
      expect(pFirst.nextOffset).toBe(1);
    }
    fW.dbState.select=(sql,_values,rows)=>sql.includes('FROM camery_quality.waivers')&&sql.includes('OFFSET')?rows.slice(0,0):rows;
    await expect(fW.store.readWaivers(fW.key,{cycle:1,expectedStateDigest:wStaged.state.digest,offset:0,limit:1},fW.host)).rejects.toMatchObject({code:'STORAGE_FAILED'});
    fW.dbState.select=(sql,_values,rows)=>sql.includes('FROM camery_quality.waivers')&&sql.includes('OFFSET')?rows.map(r=>({...r,target_kind:'free',phase:'story'})):rows;
    await expect(fW.store.readWaivers(fW.key,{cycle:1,expectedStateDigest:wStaged.state.digest,offset:0,limit:1},fW.host)).rejects.toMatchObject({code:'STORAGE_FAILED'});
    fW.dbState.select=null;
  },60_000);
});
