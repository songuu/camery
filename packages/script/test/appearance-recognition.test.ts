import {describe,expect,it} from 'vitest';
import {digest,MethodError,type MethodRunner} from '@camery/methods';
import {ModelError,type CallContext} from '@camery/model-modes';
import {AppearanceRecognitionError} from '@camery/ir/appearance-recognition';
import {fixtureId} from '../../ir/test/fixtures.js';
import {createAppearanceRecognitionMethodPack} from '../src/appearance/node/method-assets.js';
import {captureAppearance,captureAppearanceRecognitionSource} from '../src/appearance/node/source.js';
import {captureAppearanceRecognizedCandidate,createAppearanceRecognizedCandidate,generateAppearanceRecognition,prepareAppearanceRecognition} from '../src/appearance/node/generation.js';
import {z} from 'zod';

const H='a'.repeat(64);
const H2='b'.repeat(64);

function makeSource(){
  const projectId=fixtureId('app-rec-project');
  const packageId=fixtureId('app-rec-package');
  const nativeTenantId=fixtureId('app-rec-tenant');
  const epId=fixtureId('app-rec-ep');
  const charId=fixtureId('app-rec-char');
  const sceneId=fixtureId('app-rec-scene');
  const appId=fixtureId('app-rec-look');

  const context={
    contractVersion:1 as const,
    projectId,
    packageId,
    schemaVersion:'0.9.0-draft' as const,
    snapshotRevision:2,
    episode:{id:epId,version:1,label:'第一集'},
    character:{id:charId,version:1,label:'林深',role:'主角'},
    sceneRange:null,
    scenes:[{id:sceneId,version:1,label:'书店夜雨',sequence:1,characterIds:[charId]}],
    blocks:[{
      id:'b-1',
      sceneId,
      source:{collection:'scenes' as const,id:sceneId,version:1,field:'script_text' as const},
      speakerId:null,
      lineKind:null,
      text:'林深穿着深蓝风衣推门而入。',
    }],
    appearances:[{id:appId,version:1,label:'默认风衣',description:'深蓝长风衣',applicableSceneIds:[sceneId]}],
    readSet:[{id:epId,version:1},{id:charId,version:1},{id:sceneId,version:1}],
    coverage:'all_native_text_in_selected_scenes' as const,
    mediaProof:'not_loaded' as const,
  };
  const contextDigest=digest(context);
  const body={
    contractVersion:1 as const,
    tenantId:'tenant-1',
    projectKey:'project-1',
    subjectId:'user-1',
    nativeTenantId,
    command:{
      expectedSnapshotRevision:2,
      expectedWriteVersion:3,
      expectedProjectId:projectId,
      expectedPackageId:packageId,
      episodeId:epId,
      characterId:charId,
      sceneRange:null,
    },
    context,
    contextDigest,
    recognitionState:'not_requested' as const,
    nativeEffect:'not_requested' as const,
    mediaEffect:'not_requested' as const,
    adoptionProof:'not_loaded' as const,
  };
  return {...body,digest:digest(body),sceneId,charId};
}

function makeOutput(source:ReturnType<typeof makeSource>){
  const quote='林深穿着深蓝风衣';
  return {
    version:1 as const,
    contextDigest:source.contextDigest,
    observations:[{
      id:'obs-1',
      sceneId:source.sceneId,
      characterId:source.charId,
      kind:'initial_description' as const,
      facets:['clothing' as const],
      summary:'初次明确出现深蓝风衣造型。',
      before:null,
      after:'深蓝风衣',
      evidence:[{blockId:'b-1',start:0,end:quote.length,quote}],
    }],
    coverage:[{sceneId:source.sceneId,status:'observations_proposed' as const,observationIds:['obs-1']}],
  };
}

function makeReceipt(prepared:ReturnType<typeof prepareAppearanceRecognition>,output:ReturnType<typeof makeOutput>,evidence:'live_model'|'synthetic_replay'='live_model'){
  return {
    tenantId:prepared.source.tenantId,
    connectionId:'conn-1',
    modeDigest:H,
    modelIdentity:'demo-llm-v1',
    evidence,
    callId:'idem-1',
    providerRequestId:'req-1',
    inputDigest:prepared.inputDigest,
    outputDigest:digest(output),
    usage:{inputTokens:120,outputTokens:80},
  };
}

describe('appearance recognition node pipeline',()=>{
  it('builds a frozen method pack and captures valid/invalid/oversized sources',()=>{
    const pack=createAppearanceRecognitionMethodPack();
    expect(pack.manifest.id).toBe('appearance.recognize');
    expect(Object.isFrozen(pack)).toBe(true);

    const {sceneId:_s,charId:_c,...source}=makeSource();
    const captured=captureAppearanceRecognitionSource(source);
    expect(captured.digest).toBe(source.digest);
    expect(Object.isFrozen(captured)).toBe(true);

    // Invalid input & input limit
    expect(()=>captureAppearance(z.strictObject({a:z.string()}),{a:'x'.repeat(200)},'small',50)).toThrowError(AppearanceRecognitionError);
    try{captureAppearance(z.strictObject({a:z.string()}),{a:'x'.repeat(200)},'small',50);}
    catch(err){expect((err as AppearanceRecognitionError).code).toBe('INPUT_LIMIT');}

    // Tampered source digest -> CONFLICT
    expect(()=>captureAppearanceRecognitionSource({...source,digest:H2})).toThrowError(AppearanceRecognitionError);
    // Mismatched command vs context -> CONFLICT
    const badBody={...source,command:{...source.command,expectedSnapshotRevision:99}};
    const {digest:_d,...rest}=badBody;
    expect(()=>captureAppearanceRecognitionSource({...rest,digest:digest(rest)})).toThrowError(AppearanceRecognitionError);
  });

  it('prepares, builds, and re-captures recognized candidates with tamper rejection',()=>{
    const full=makeSource();
    const {sceneId:_s,charId:_c,...source}=full;
    const prepared=prepareAppearanceRecognition(source);
    const output=makeOutput(full);
    const receipt=makeReceipt(prepared,output,'live_model');

    const created=createAppearanceRecognizedCandidate(source,output,receipt);
    expect(created.status).toBe('candidate');
    expect(created.reviewState).toBe('not_reviewed');

    const recaptured=captureAppearanceRecognizedCandidate(source,created);
    expect(recaptured.digest).toBe(created.digest);

    // Tampered candidate digest -> CONFLICT
    expect(()=>captureAppearanceRecognizedCandidate(source,{...created,digest:H2})).toThrowError(AppearanceRecognitionError);
    // Tampered receipt outputDigest -> CONFLICT
    expect(()=>createAppearanceRecognizedCandidate(source,output,{...receipt,outputDigest:H2})).toThrowError(AppearanceRecognitionError);
  });

  it('executes generateAppearanceRecognition for live_model and synthetic_replay and enforces preflight/result boundaries',async()=>{
    const full=makeSource();
    const {sceneId:_s,charId:_c,...source}=full;
    const prepared=prepareAppearanceRecognition(source);
    const output=makeOutput(full);

    const call:CallContext={
      tenantId:source.tenantId,
      connectionId:'conn-1',
      modeDigest:H,
      idempotencyKey:'idem-1',
      signal:new AbortController().signal,
    };

    // live_model success
    const liveReceipt=makeReceipt(prepared,output,'live_model');
    const liveRunner:Pick<MethodRunner,'run'>={
      async run(){
        return {
          status:'candidate',
          method:prepared.method,
          output,
          trace:[{tool:'method.generate',effect:'paid',network:true,evidence:'live_model',status:'completed',modelCall:liveReceipt}],
        } as never;
      },
    };
    const liveResult=await generateAppearanceRecognition({source,method:prepared.method,runner:liveRunner,call});
    expect(liveResult.outputDigest).toBe(digest(output));

    // synthetic_replay success
    const replayReceipt=makeReceipt(prepared,output,'synthetic_replay');
    const replayRunner:Pick<MethodRunner,'run'>={
      async run(){
        return {
          status:'candidate',
          method:prepared.method,
          output,
          trace:[{tool:'method.generate',effect:'read',network:false,evidence:'synthetic_replay',status:'completed',modelCall:replayReceipt}],
        } as never;
      },
    };
    const replayResult=await generateAppearanceRecognition({source,method:prepared.method,runner:replayRunner,call});
    expect(replayResult.model.evidence).toBe('synthetic_replay');

    // Preflight errors: wrong tenant, wrong method digest, aborted signal, missing getter
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:liveRunner,call:{...call,tenantId:'other'}})).rejects.toThrowError(MethodError);
    await expect(generateAppearanceRecognition({source,method:{...prepared.method,digest:H2},runner:liveRunner,call})).rejects.toThrowError(MethodError);
    const aborted=new AbortController();aborted.abort();
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:liveRunner,call:{...call,signal:aborted.signal}})).rejects.toThrowError(MethodError);
    const getterCall={...call};
    Object.defineProperty(getterCall,'tenantId',{enumerable:true,get(){return source.tenantId;}});
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:liveRunner,call:getterCall})).rejects.toThrowError(MethodError);

    // Runner throws ModelError, MethodError, or unknown Error
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:{async run(){throw new ModelError('RATE_LIMITED','limit','not_sent');}},call})).rejects.toThrowError(ModelError);
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:{async run(){throw new MethodError('EXECUTION_FAILED','fail','unknown');}},call})).rejects.toThrowError(MethodError);
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:{async run(){throw new Error('boom');}},call})).rejects.toThrowError(MethodError);

    // Result errors: mismatched scope, mismatched trace/evidence, malformed output, post-call abort
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:{async run(){return {status:'candidate',method:prepared.method,output,trace:[{tool:'method.generate',effect:'paid',network:true,evidence:'live_model',status:'completed',modelCall:{...liveReceipt,connectionId:'wrong'}}]} as never;}},call})).rejects.toThrowError(MethodError);
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:{async run(){return {status:'candidate',method:prepared.method,output,trace:[{tool:'method.generate',effect:'read',network:true,evidence:'live_model',status:'completed',modelCall:liveReceipt}]} as never;}},call})).rejects.toThrowError(MethodError);
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:{async run(){return {bad:true} as never;}},call})).rejects.toThrowError(MethodError);

    const lateAbort=new AbortController();
    await expect(generateAppearanceRecognition({source,method:prepared.method,runner:{async run(){lateAbort.abort();return {status:'candidate',method:prepared.method,output,trace:[{tool:'method.generate',effect:'paid',network:true,evidence:'live_model',status:'completed',modelCall:liveReceipt}]} as never;}},call:{...call,signal:lateAbort.signal}})).rejects.toThrowError(MethodError);
  });
});
