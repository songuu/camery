import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ANCHOR_SUBTABS,DIRECTOR_SUBTABS,type AnchorSubTab,type DirectorSubTab} from './app/navigation.js';
import {SubTabBar} from './app/SubTabBar.js';
import {AnchorKindSchema,type AnchorAsset,type AnchorKind} from '@camery/ir/anchors';
import type {WorkbenchState,WorkbenchCandidateDetail,WorkbenchActionReceipt} from '@camery/ir/workbench';
import {ApiClient,ApiError,type Identity} from './api.js';
import {newAnchorId} from './anchor-library-file.js';
import {ANCHOR_PENDING_FILE_BYTES,captureAnchorNativePending,captureAnchorCandidateNavigation,readAnchorNativePending,exportAnchorNativePending,sameAnchorScope,type AnchorNativePending,type AnchorNativeScope,type AnchorRootOffer,type AnchorCandidateNavigation} from './anchor-native-pending.js';
import './anchor-native-styles.css';
import {AnchorNativeCatalogPane} from './AnchorNativeCatalogPane.js';
import {AnchorProductionFields,createAnchorProductionDraft,compileAnchorProductionDraft} from './AnchorProductionFields.js';
import {AnchorCastingWorkspace} from './AnchorCastingWorkspace.js';
import {useVoiceCastingWorkspace} from './VoiceCastingWorkspace.js';
import {AppearanceTimelinePane} from './AppearanceTimelinePane.js';
import {useAppearanceRecognitionWorkspace} from './AppearanceRecognitionWorkspace.js';
import {useAppearanceReviewWorkspace} from './AppearanceReviewWorkspace.js';
import {useAppearanceNativeWorkspace} from './AppearanceNativeWorkspace.js';
import {DirectorPlanWorkspace} from './DirectorPlanWorkspace.js';
import type {DirectorReadbackNavigation} from './director-plan-readback.js';
import {useBlockingWorkspace} from './BlockingWorkspace.js';
import {useShotCameraWorkspace} from './ShotCameraWorkspace.js';
import {StoryboardWorkspace} from './StoryboardWorkspace.js';
import {ShotCardLibraryPane} from './ShotCardLibraryPane.js';
import {useShotCardSelectionWorkspace} from './ShotCardSelectionWorkspace.js';
import {useModelShootabilityWorkspace} from './ModelShootabilityWorkspace.js';
import {useFrameGenerationWorkspace} from './workbench/generation/FrameGenerationWorkspace.js';
import type {StoryboardRevisionOffer} from './storyboard-revision-offer.js';
import {RhythmStripWorkspace} from './RhythmStripWorkspace.js';
import {StoryboardWorkbench} from './workbench/StoryboardWorkbench.js';
import type {WorkbenchAgentCommentOffer} from './workbench/agent/comment-handoff.js';
import type {CompensationNavigation} from './workbench/agent/undo-data.js';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;section:'anchors'|'director'|null;anchorSubTab:AnchorSubTab;directorSubTab:DirectorSubTab;localDraftPane?:ReactNode;incomingRoot:AnchorRootOffer|null;incomingDirectorReadback?:DirectorReadbackNavigation|null;incomingAgentComment?:WorkbenchAgentCommentOffer|null;incomingCompensation?:CompensationNavigation|null;onSelectAnchorSubTab:(next:AnchorSubTab)=>void;onSelectDirectorSubTab:(next:DirectorSubTab)=>void;onOpenSection:(section:'anchors'|'director',subTab?:AnchorSubTab|DirectorSubTab)=>void;onOpen:()=>void;onCandidate:(value:Omit<AnchorCandidateNavigation,'sequence'>)=>void}
type Upgrade=Awaited<ReturnType<ApiClient['workbenchUpgradeCandidate']>>;
type Retained={entry:AnchorNativePending;epoch:number|null;client:ApiClient|null};
type Stage={entry:AnchorNativePending;epoch:number;client:ApiClient};
const labels:Record<AnchorKind,string>={character:'角色',set:'场景',prop:'道具',style:'画风',voice:'声音',host:'主持人'};
const actions={anchor:'提交锚点候选',upgrade:'提交项目升级候选',upgrade_adopt:'采用项目升级',upgrade_reject:'拒绝项目升级'};
function message(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({UNAUTHENTICATED:'连接已失效。原命令保留，请回到原身份恢复。',FORBIDDEN:'当前身份没有执行此操作的权限。',SCHEMA_UPGRADE_REQUIRED:'请先准备并人审采用项目结构升级。',CONFLICT:'项目、来源或命令存在冲突；原命令保留，不会换键重发。',SNAPSHOT_STALE:'正式快照已变化；如结果不明，先用原命令确认原回执。',WRITE_VERSION_CONFLICT:'写版本已变化；原请求键和命令保留。',BAD_RESPONSE:'响应与原命令不匹配，无法确认结果。',INVALID_REQUEST:'内容或恢复文件不符合协议，请保留原稿。',INVALID_INPUT:'服务没有接受这份命令；原记录保留。',INPUT_LIMIT:'完整内容超过预算，未截断处理。',NOT_FOUND:'正式项目、对象或候选不存在。',NETWORK_FAILED:'连接中断，写入结果尚未确认。',TIMEOUT:'响应超时，写入结果尚未确认。',STORAGE_FAILED:'服务暂不可用；写入结果尚未确认。',CANCELLED:'读取已取消；已发送的写操作不会因此撤销。'} as Record<string,string>)[code]??'本次操作未能确认。请保留完整原命令。';
}
function candidateMatches(entry:AnchorNativePending,value:WorkbenchCandidateDetail):boolean{
  const intent=entry.intent;if(intent.kind!=='anchor'&&intent.kind!=='upgrade')return false;
  return value.projectKey===entry.scope.projectId&&value.managed&&value.source.kind==='manual'&&value.applicationId===intent.command.applicationId&&value.baseRevision===entry.baseline.snapshotRevision&&value.baseWriteVersion===entry.baseline.writeVersion&&value.scope.kind==='project'&&value.scope.id===entry.baseline.nativeProjectId;
}

/** Kept mounted above project-scoped panes so an uncertain original command survives identity/project changes. */
export function AnchorNativeWorkspace(props:Props){
  const {client,identity,generation,projectId,active,section,anchorSubTab,directorSubTab,localDraftPane,incomingRoot,incomingDirectorReadback,incomingAgentComment,incomingCompensation,onSelectAnchorSubTab,onSelectDirectorSubTab,onOpenSection,onOpen,onCandidate}=props;
  const scope:AnchorNativeScope|null=identity&&projectId?{tenantId:identity.tenantId,userId:identity.userId,projectId}:null;
  const scopeKey=JSON.stringify([generation,scope]),binding=useRef({key:scopeKey,client,epoch:0,active,scope});
  if(binding.current.key!==scopeKey||binding.current.client!==client)binding.current={key:scopeKey,client,epoch:binding.current.epoch+1,active,scope};
  else binding.current={...binding.current,active,scope};
  const epoch=binding.current.epoch;
  const [head,setHead]=useState<{epoch:number;value:WorkbenchState}|null>(null),[stage,setStage]=useState<Stage|null>(null);
  const [pending,setPending]=useState<Retained|null>(null),pendingRef=useRef<Retained|null>(null);
  const [candidate,setCandidate]=useState<{epoch:number;entry:AnchorNativePending;value:WorkbenchCandidateDetail}|null>(null),[receipt,setReceipt]=useState<WorkbenchActionReceipt|null>(null);
  const [upgradeId,setUpgradeId]=useState(''),[upgrade,setUpgrade]=useState<{epoch:number;value:Upgrade}|null>(null),[reason,setReason]=useState('');
  const [kind,setKind]=useState<AnchorKind>('character'),[label,setLabel]=useState(''),[description,setDescription]=useState(''),[asset,setAsset]=useState<AnchorAsset|null>(null);
  const [production,setProduction]=useState(createAnchorProductionDraft);
  const [source,setSource]=useState<{id:string;version:number}|null>(null),[imported,setImported]=useState<AnchorNativePending|null>(null);
  const [retainAsset,setRetainAsset]=useState(false),[assetRetentionReason,setAssetRetentionReason]=useState('');
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[reading,setReading]=useState(false),[writing,setWriting]=useState(false);
  const alive=useRef(true),readSerial=useRef(0),readLock=useRef(false),writeLock=useRef(false),controller=useRef<AbortController|null>(null),draftRevision=useRef(0);
  const currentHead=head?.epoch===epoch?head.value:null,currentStage=stage?.epoch===epoch&&stage.client===client?stage:null;
  const currentCandidate=candidate?.epoch===epoch?candidate:null,currentUpgrade=upgrade?.epoch===epoch?upgrade.value:null;
  const detached=!!pending&&(pending.epoch!==epoch||pending.client!==client||!sameAnchorScope(pending.entry.scope,scope));
  const blocked=reading||writing||!!pending,offered=incomingRoot&&sameAnchorScope(incomingRoot,scope)?incomingRoot:null;
  const appearanceNative=useAppearanceNativeWorkspace({client,identity,generation,projectId,active,blocked,onOpen:()=>onOpenSection('anchors','appearance'),onCandidate});
  const review=useAppearanceReviewWorkspace({client,identity,generation,projectId,active,blocked,onOpen:()=>onOpenSection('anchors','appearance'),nativeBlocked:blocked||appearanceNative.occupied,onNativeOffer:appearanceNative.offer});
  const recognition=useAppearanceRecognitionWorkspace({client,identity,generation,projectId,active,blocked,onOpen:()=>onOpenSection('anchors','appearance'),reviewBlocked:blocked||review.occupied,onReviewOffer:review.offer});
  const voiceCasting=useVoiceCastingWorkspace({client,identity,generation,projectId,active,blocked,onOpen:()=>onOpenSection('anchors','native'),onCandidate});
  const blocking=useBlockingWorkspace({client,identity,generation,projectId,active,blocked,onOpen:()=>onOpenSection('director','staging'),onCandidate});
  const shotCamera=useShotCameraWorkspace({client,identity,generation,projectId,active,blocked,onOpen:()=>onOpenSection('director','staging'),onCandidate});
  const shotCards=useShotCardSelectionWorkspace({client,identity,generation,projectId,active,blocked,onCandidate});
  const [storyboardRevision,setStoryboardRevision]=useState<StoryboardRevisionOffer|null>(null),storyboardRevisionSerial=useRef(0);
  function offerStoryboardRevision(value:Omit<StoryboardRevisionOffer,'sequence'>){const now=binding.current;if(!alive.current||now.client!==client||now.epoch!==epoch||!now.active||pendingRef.current||writeLock.current||readLock.current||!sameAnchorScope(value.scope,now.scope))return;setStoryboardRevision({...value,sequence:++storyboardRevisionSerial.current});}
  const modelAssessment=useModelShootabilityWorkspace({client,identity,generation,projectId,active,blocked,onRevision:offerStoryboardRevision});
  const frameGeneration=useFrameGenerationWorkspace({client,identity,generation,projectId,active,blocked,onCandidate});
  const current=(capturedEpoch:number,capturedClient:ApiClient)=>alive.current&&binding.current.epoch===capturedEpoch&&binding.current.client===capturedClient;
  function retain(value:Retained|null){pendingRef.current=value;setPending(value);}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;readSerial.current++;controller.current?.abort();};},[]);
  useEffect(()=>{readSerial.current++;controller.current?.abort();readLock.current=false;setReading(false);setHead(null);setStage(null);setCandidate(null);setReceipt(null);setUpgrade(null);setUpgradeId('');setImported(null);setLabel('');setDescription('');setAsset(null);setProduction(createAnchorProductionDraft());setRetainAsset(false);setAssetRetentionReason('');setSource(null);setError('');setNotice('');},[epoch]);
  useEffect(()=>{if(!active){readSerial.current++;controller.current?.abort();readLock.current=false;setReading(false);setImported(null);}},[active]);
  function changed(){draftRevision.current++;setStage(null);setError('');setNotice('');}
  function beginRead(){
    if(!binding.current.active||!client||!scope||readLock.current||writeLock.current)return null;
    const serial=++readSerial.current,signal=new AbortController();controller.current?.abort();controller.current=signal;readLock.current=true;setReading(true);setError('');
    return {serial,signal,epoch,client,scope};
  }
  function readCurrent(ticket:NonNullable<ReturnType<typeof beginRead>>){return current(ticket.epoch,ticket.client)&&binding.current.active&&ticket.serial===readSerial.current&&!ticket.signal.signal.aborted;}
  function finishRead(ticket:NonNullable<ReturnType<typeof beginRead>>){if(ticket.serial===readSerial.current&&alive.current){readLock.current=false;setReading(false);}}
  async function refresh(){
    const ticket=beginRead();if(!ticket)return;
    try{const value=await ticket.client.getWorkbenchState(projectId,ticket.signal.signal);if(!readCurrent(ticket))return;setHead({epoch,value});setStage(null);setUpgrade(null);setNotice('已读取实际正式状态；没有提交或采用。');}
    catch(problem){if(readCurrent(ticket))setError(message(problem));}finally{finishRead(ticket);}
  }
  function baseline(value:WorkbenchState){if(!value.actorId)throw new ApiError('FORBIDDEN');return {nativeProjectId:value.projectId,actorId:value.actorId,schemaVersion:value.schemaVersion,snapshotRevision:value.snapshotRevision,writeVersion:value.writeVersion};}
  function freezeIntent(createIntent:()=>AnchorNativePending['intent'],value:WorkbenchState){
    if(!client||!scope||!active||readLock.current||writeLock.current||pendingRef.current)return;
    try{const entry=captureAnchorNativePending({schema:'camery.anchor-native-pending/local-v1',scope,baseline:baseline(value),intent:createIntent()});draftRevision.current++;setStage({entry,epoch,client});setError('');setNotice('完整命令已冻结，尚未发送。请核对后明确提交。');}catch(problem){setError(message(problem));}
  }
  function freezeRoot(){
    if(!currentHead?.canWrite||currentHead.schemaVersion!=='0.9.0-draft')return;
    freezeIntent(()=>{
      const content=compileAnchorProductionDraft(kind,production);
      return {kind:'anchor',command:{applicationId:'anchor-'+newAnchorId(),expectedProjectId:currentHead.projectId,expectedSnapshotRevision:currentHead.snapshotRevision,expectedWriteVersion:currentHead.writeVersion,edit:{kind:'create_anchor',value:{id:newAnchorId(),kind,label,description,asset,...(content?{production:content}:{})}},...(retainAsset&&asset?{retainedSources:[{pin:{collection:'assets' as const,id:asset.assetId,version:asset.assetVersion},reason:assetRetentionReason.trim()}]}:{})}};
    },currentHead);
  }
  function freezeUpgrade(){if(!currentHead?.canWrite||currentHead.schemaVersion==='0.9.0-draft')return;freezeIntent(()=>({kind:'upgrade',command:{applicationId:'anchor-upgrade-'+newAnchorId(),expectedProjectId:currentHead.projectId,expectedSnapshotRevision:currentHead.snapshotRevision,expectedWriteVersion:currentHead.writeVersion}}),currentHead);}
  async function send(saved:Retained){
    const actual=binding.current;if(writeLock.current||readLock.current||!actual.active||!actual.client||!sameAnchorScope(saved.entry.scope,actual.scope)||saved.epoch!==actual.epoch||saved.client!==actual.client||pendingRef.current!==saved)return;
    const requestClient=actual.client,requestEpoch=actual.epoch,entry=saved.entry;writeLock.current=true;setWriting(true);setError('');setNotice('原命令已保留；正在确认实际结果。');
    const accepts=()=>current(requestEpoch,requestClient)&&pendingRef.current===saved;
    try{
      // Replays retain the old expectations; only the native identity binding is re-read here.
      const actualHead=await requestClient.getWorkbenchState(entry.scope.projectId);if(!accepts())return;
      if(actualHead.projectId!==entry.baseline.nativeProjectId||actualHead.actorId!==entry.baseline.actorId)throw new ApiError('CONFLICT');
      const intent=entry.intent;
      if(intent.kind==='anchor'||intent.kind==='upgrade'){
        const value=intent.kind==='anchor'?await requestClient.prepareAnchorCandidate(entry.scope.projectId,intent.command):await requestClient.prepareWorkbenchUpgrade(entry.scope.projectId,intent.command);
        if(!accepts())return;if(!candidateMatches(entry,value))throw new ApiError('BAD_RESPONSE');
        setCandidate({epoch:requestEpoch,entry,value});if(intent.kind==='upgrade')setUpgradeId(value.candidateId);
        setStage(null);setHead(null);setUpgrade(null);
        if(value.status!=='prepared')retain(null);
        setNotice(value.status==='prepared'?'已读到原准备记录，尚需使用原请求继续确认。':`已取得实际候选记录：${value.status}。未自动采用。`);
      }else{
        const value=intent.kind==='upgrade_adopt'?await requestClient.adoptWorkbenchCandidate(entry.scope.projectId,intent.candidateId,intent.requestId,intent.command):await requestClient.rejectWorkbenchCandidate(entry.scope.projectId,intent.candidateId,intent.requestId,intent.command);
        if(!accepts())return;if(value.changeId!==intent.candidateId)throw new ApiError('BAD_RESPONSE');
        if(value.adoption&&(value.adoption.scope.kind!=='project'||value.adoption.scope.id!==entry.baseline.nativeProjectId||value.adoption.actor_id!==entry.baseline.actorId))throw new ApiError('BAD_RESPONSE');
        setReceipt(value);setUpgradeId(intent.candidateId);setUpgrade(null);setHead(null);setStage(null);retain(null);setNotice(`已取得实际决策回执：${value.status}。请明确重读正式状态。`);
      }
    }catch(problem){if(accepts())setError(message(problem));}
    finally{writeLock.current=false;if(alive.current)setWriting(false);}
  }
  function submitStage(){if(!currentStage||!active||pendingRef.current||writeLock.current||readLock.current)return;const saved={entry:currentStage.entry,epoch,client};retain(saved);void send(saved);}
  async function openFile(file:File){
    const ticket=beginRead();if(!ticket||pendingRef.current){if(ticket)finishRead(ticket);return;}
    setImported(null);
    try{if(file.size>ANCHOR_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const entry=readAnchorNativePending(new Uint8Array(await file.arrayBuffer()));if(readCurrent(ticket)&&!pendingRef.current)setImported(entry);}
    catch(problem){if(readCurrent(ticket))setError(message(problem));}finally{finishRead(ticket);}
  }
  async function readUpgrade(){
    if(!upgradeId)return;const ticket=beginRead();if(!ticket)return;const id=upgradeId;
    try{
      const actual=await ticket.client.getWorkbenchState(projectId,ticket.signal.signal);if(!readCurrent(ticket))return;
      const value=await ticket.client.workbenchUpgradeCandidate(projectId,id,ticket.signal.signal);if(!readCurrent(ticket)||id!==upgradeId)return;
      if(value.candidate.scope.kind!=='project'||value.candidate.scope.id!==actual.projectId||value.candidate.snapshotRevision!==actual.snapshotRevision||value.candidate.writeVersion!==actual.writeVersion)throw new ApiError('CONFLICT');
      setHead({epoch,value:actual});setUpgrade({epoch,value});setStage(null);setError('');
    }catch(problem){if(readCurrent(ticket))setError(message(problem));}finally{finishRead(ticket);}
  }
  function freezeDecision(kind:'upgrade_adopt'|'upgrade_reject'){
    const value=currentUpgrade?.candidate;if(!value||!currentHead?.canReview||!(kind==='upgrade_adopt'?value.canAdopt:value.canReject)||value.snapshotRevision!==currentHead.snapshotRevision||value.writeVersion!==currentHead.writeVersion)return;
    const command={scope:{kind:'project' as const,id:currentHead.projectId},expectedSnapshotRevision:value.snapshotRevision,expectedWriteVersion:value.writeVersion};
    freezeIntent(()=>{const original={candidateId:value.candidateId,requestId:'anchor-upgrade-decision-'+newAnchorId()};return kind==='upgrade_adopt'?{kind,...original,command}:{kind,...original,command:{...command,reason:reason.trim()}};},currentHead);
  }
  function download(entry:AnchorNativePending){try{exportAnchorNativePending(entry);setError('');}catch(problem){setError(message(problem));}}
  function openCandidate(){
    if(!currentCandidate||!scope||!client||!active||blocked)return;const {entry,value}=currentCandidate;
    if(entry.intent.kind!=='anchor'||!sameAnchorScope(entry.scope,scope)||!candidateMatches(entry,value))return;
    onCandidate(captureAnchorCandidateNavigation({...scope,nativeProjectId:entry.baseline.nativeProjectId,candidateId:value.candidateId,applicationId:entry.intent.command.applicationId}));
  }
  const recoverable=!!pending&&!!client&&sameAnchorScope(pending.entry.scope,scope);
  const connectedProject=Boolean(client&&scope);
  const effectiveAnchorSub:AnchorSubTab=!connectedProject&&anchorSubTab!=='local'?'local':anchorSubTab;
  const showDirector=section==='director';
  const showAnchors=section==='anchors';
  const showStoryboard=showDirector&&directorSubTab==='storyboard';
  const showStaging=showDirector&&directorSubTab==='staging';
  const showGeneration=showDirector&&directorSubTab==='generation';
  const showAnchorNative=showAnchors&&effectiveAnchorSub==='native';
  const showAppearance=showAnchors&&effectiveAnchorSub==='appearance';
  const showLocalDraft=showAnchors&&effectiveAnchorSub==='local';
  const showFloatingPending=!!pending&&(detached||!active||!showAnchorNative);
  return <>
    {showFloatingPending&&<section className="anchor-native-recovery" role="status"><h2>锚点原操作仍有待确认记录</h2><p>{pending.entry.scope.tenantId} / {pending.entry.scope.projectId} · {pending.entry.scope.userId}</p><p>当前窗口保留完整原命令；不会在其他身份或项目自动重发。关闭前可导出。移除本地记录不撤销可能已保存的操作。</p><button type="button" onClick={()=>download(pending.entry)}>导出原命令</button><button type="button" disabled={!recoverable||writing} onClick={()=>{const saved=pendingRef.current;if(!saved||!binding.current.client||!sameAnchorScope(saved.entry.scope,binding.current.scope))return;retain({...saved,epoch:binding.current.epoch,client:binding.current.client});onOpenSection('anchors','native');onOpen();}}>回到原身份与项目后明确恢复</button><button type="button" disabled={writing} onClick={()=>{retain(null);setStage(null);setNotice('已移除本地记录；没有撤销服务端操作。');}}>明确移除本地记录</button></section>}
    {showDirector&&<SubTabBar label="导演分镜与出片子视图" kicker="04 / DIRECTOR & STORYBOARD" title="导演分镜与出片" options={DIRECTOR_SUBTABS} value={directorSubTab} connected={connectedProject} onChange={onSelectDirectorSubTab}/>}
    {showAnchors&&<SubTabBar label="锚点工作台子视图" kicker="04 / ANCHORS & CASTING" title="锚点工作台" options={ANCHOR_SUBTABS} value={effectiveAnchorSub} connected={connectedProject} onChange={onSelectAnchorSubTab}/>}
    <div className={active?'studio-subpane-body':undefined}>
      <div hidden={active&&!showGeneration}>
        <ShotCardLibraryPane client={client} identity={identity} generation={generation} projectId={projectId} active={active} blocked={blocked} onChoiceOffer={shotCards.offerChoice} choiceAction={shotCards.choiceAction}/>
        {shotCards.pane}
        {modelAssessment.pane}
        {frameGeneration.pane}
      </div>
      <div hidden={active&&!showStoryboard}>
        <StoryboardWorkbench client={client} identity={identity} generation={generation} projectId={projectId} active={active} incomingCompensation={incomingCompensation??null} incomingAgentComment={incomingAgentComment??null} blocked={blocked} cameraBlocked={blocked||shotCamera.occupied} onCandidate={onCandidate} onEdit={offerStoryboardRevision} onCamera={value=>{if(client&&current(epoch,client)&&binding.current.active&&!pendingRef.current&&!writeLock.current&&!readLock.current){onOpenSection('director','staging');void shotCamera.offer(value);}}}/>
        <RhythmStripWorkspace client={client} identity={identity} generation={generation} projectId={projectId} active={active} blocked={blocked} onCandidate={onCandidate}/>
        <StoryboardWorkspace client={client} identity={identity} generation={generation} projectId={projectId} active={active} blocked={blocked} onCandidate={onCandidate} incomingEdit={storyboardRevision}/>
      </div>
      <div hidden={active&&!showStaging}>
        <DirectorPlanWorkspace client={client} identity={identity} generation={generation} projectId={projectId} active={active} blocked={blocked} incomingReadback={incomingDirectorReadback??null} onCandidate={onCandidate}/>
        {blocking.pane}
        {shotCamera.pane}
      </div>
      <div hidden={active&&!showAppearance}>
        {client&&identity&&projectId&&<div style={{display:active?'block':'none'}}><AppearanceTimelinePane client={client} tenantId={identity.tenantId} userId={identity.userId} projectId={projectId} generation={generation} active={active} recognitionBlocked={blocked||recognition.occupied} onRecognitionOffer={recognition.offer}/></div>}
        {recognition.pane}
        {review.pane}
        {appearanceNative.pane}
      </div>
      <div hidden={active&&!showAnchorNative}>
        <section className="anchor-native-workspace" style={{display:active?'block':'none'}} aria-label="锚点正式候选"><header><span>LOCAL DRAFT → NATIVE CANDIDATE</span><h2>把这一版交给正式项目</h2><p>本地资料保留原样。准备候选、审阅差异和正式采用分别进行。</p></header>
          {!client||!scope?<p>连接工作区并选择项目后，可准备正式候选；本地锚点编辑仍可独立使用。</p>:<>
            <div className="anchor-native-actions"><button type="button" disabled={!active||reading||writing} onClick={()=>{void refresh();}}>读取正式项目状态</button><label>读取待确认命令文件<input type="file" accept=".json,application/json" disabled={!active||blocked} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void openFile(file);}}/></label></div>
            {currentHead&&<p>原生项目 <code>{currentHead.projectId}</code> · {currentHead.schemaVersion} · 快照 {currentHead.snapshotRevision} / 写版本 {currentHead.writeVersion} · {currentHead.nativePending} 份待处理候选</p>}
            <AnchorNativeCatalogPane key={epoch} client={client} projectId={projectId} active={active} blocked={blocked} generationBlocked={blocked||frameGeneration.occupied} onGenerationSource={value=>{if(current(epoch,client)&&binding.current.active&&!pendingRef.current&&!writeLock.current&&!readLock.current){onOpenSection('director','generation');void frameGeneration.offer(value);}}} modelAssessmentBlocked={blocked||modelAssessment.occupied} onModelAssessmentOffer={value=>{if(current(epoch,client)&&binding.current.active&&!pendingRef.current&&!writeLock.current&&!readLock.current){onOpenSection('director','generation');void modelAssessment.offer(value);}}} shotCardBlocked={blocked||shotCards.occupied} onShotCardOffer={value=>{if(current(epoch,client)&&binding.current.active&&!pendingRef.current&&!writeLock.current&&!readLock.current){onOpenSection('director','generation');void shotCards.offerShot(value);}}} shotCameraBlocked={blocked||shotCamera.occupied} onShotCameraOffer={value=>{if(current(epoch,client)&&binding.current.active&&!pendingRef.current&&!writeLock.current&&!readLock.current){onOpenSection('director','staging');void shotCamera.offer(value);}}} blockingBlocked={blocked||blocking.occupied} onBlockingSourceOffer={value=>{if(current(epoch,client)&&binding.current.active&&!pendingRef.current&&!writeLock.current&&!readLock.current){onOpenSection('director','staging');void blocking.offer(value);}}} voiceCastingBlocked={blocked||voiceCasting.occupied} onVoiceCastingOffer={value=>{if(current(epoch,client)&&binding.current.active&&!pendingRef.current&&!writeLock.current&&!readLock.current){onOpenSection('anchors','native');void voiceCasting.offer(value);}}} candidateHint={currentCandidate?.entry.intent.kind==='anchor'?currentCandidate.value.candidateId:null} getWorkspaceRevision={()=>draftRevision.current} onDraftChange={changed} onFreeze={(value,create)=>{if(!current(epoch,client)||!binding.current.active||pendingRef.current||writeLock.current||readLock.current||!value.canWrite)return;setHead({epoch,value});freezeIntent(()=>{const prepared=create();return {kind:'anchor',command:{applicationId:'anchor-'+newAnchorId(),expectedProjectId:value.projectId,expectedSnapshotRevision:value.snapshotRevision,expectedWriteVersion:value.writeVersion,edit:prepared.edit,...(prepared.retainedSources!==undefined?{retainedSources:prepared.retainedSources}:{})}};},value);}}/>
            {currentHead&&currentHead.schemaVersion!=='0.9.0-draft'&&<aside><h3>先准备项目结构升级</h3><p>每次只升相邻版本，独立准备并人审采用；不会自动迁移本地草案。已有活动候选须先处理。</p><button type="button" disabled={!active||blocked||!currentHead.canWrite} onClick={freezeUpgrade}>冻结项目升级命令，先核对</button></aside>}
            {offered&&<aside><p>本地根锚点：{offered.source.label} · {offered.source.id} / v{offered.source.version}。带入后将新建独立原生 ID，不复制本地版本号为正式历史。</p><button type="button" disabled={!active||blocked} onClick={()=>{setKind(offered.source.kind);setProduction(createAnchorProductionDraft());setLabel(offered.source.label);setDescription(offered.source.description);setAsset(offered.source.asset);setRetainAsset(false);setAssetRetentionReason('');setSource({id:offered.source.id,version:offered.source.version});changed();}}>明确带入这份本地版本</button></aside>}
            <fieldset disabled={!active||blocked}><legend>新建正式根锚点候选</legend><label>类别<select value={kind} onChange={event=>{const parsed=AnchorKindSchema.safeParse(event.target.value);if(parsed.success){setKind(parsed.data);setProduction(createAnchorProductionDraft());changed();}}}>{AnchorKindSchema.options.map(item=><option key={item} value={item}>{labels[item]}</option>)}</select></label><label>名称<input value={label} maxLength={256} onChange={event=>{setLabel(event.target.value);changed();}}/></label><label>完整说明<textarea value={description} maxLength={16_384} onChange={event=>{setDescription(event.target.value);changed();}}/></label><AnchorProductionFields kind={kind} value={production} sceneSource={currentHead?{client,projectId,head:currentHead,active,blocked}:undefined} onChange={value=>{setProduction(value);changed();}}/>{source&&<p>整理自本地 {source.id} / v{source.version}；这项本地来源说明不代表正式采用证明。</p>}{asset?<><details><summary>待核原生资产引用元数据</summary><pre>{JSON.stringify(asset,null,2)}</pre></details><label className="anchor-native-retention-choice"><input type="checkbox" checked={retainAsset} onChange={event=>{setRetainAsset(event.target.checked);changed();}}/><span>明确保留这份确切资产版本，须由服务端历史确认</span></label>{retainAsset&&<label>保留理由<textarea value={assetRetentionReason} maxLength={500} onChange={event=>{setAssetRetentionReason(event.target.value);changed();}}/></label>}<button type="button" onClick={()=>{setAsset(null);setRetainAsset(false);setAssetRetentionReason('');changed();}}>移除媒体引用，仅提交文字候选</button><p>服务端须在当前原生项目找到相同资产版本与摘要；本页不读取或验证媒体文件。</p></>:<p>未带媒体引用；可准备文字候选，不代表已完成试镜。</p>}<button type="button" disabled={!currentHead?.canWrite||currentHead.schemaVersion!=='0.9.0-draft'||!label.trim()||!description.trim()||retainAsset&&!assetRetentionReason.trim()} onClick={freezeRoot}>冻结完整候选命令，先核对</button></fieldset>
            {currentStage&&<aside className="anchor-native-stage"><h3>待执行：{actions[currentStage.entry.intent.kind]}</h3><p>尚未发送。新请求键和完整正文已经固定；发送后结果不明时将保留同一命令。</p><details open><summary>完整归属、基线与命令</summary><pre>{JSON.stringify(currentStage.entry,null,2)}</pre></details><button type="button" disabled={!active||blocked} onClick={submitStage}>明确{actions[currentStage.entry.intent.kind]}</button><button type="button" disabled={writing} onClick={()=>download(currentStage.entry)}>导出这份冻结命令</button><button type="button" disabled={writing||!!pending} onClick={changed}>放弃尚未发送的预览</button></aside>}
            {pending&&!detached&&<aside className="anchor-native-recovery"><h3>保留的原操作：{actions[pending.entry.intent.kind]}</h3><p>任何错误均未自动生成新请求键。重试先核原生身份映射，仍发送原正文与原期待版本；不会把新状态填进旧命令。</p><details><summary>完整原命令</summary><pre>{JSON.stringify(pending.entry,null,2)}</pre></details><button type="button" disabled={!active||reading||writing} onClick={()=>{const saved=pendingRef.current;if(saved)void send(saved);}}>使用原请求继续确认</button><button type="button" onClick={()=>download(pending.entry)}>导出完整原命令</button><button type="button" disabled={writing} onClick={()=>{retain(null);setStage(null);setNotice('仅移除了本地记录；服务端可能已保存。');}}>明确移除本地记录</button></aside>}
            {imported&&<aside><h3>待载入原操作文件</h3><p>{imported.scope.tenantId} / {imported.scope.projectId} · {imported.scope.userId} · {actions[imported.intent.kind]}</p><p>文件只表达原意图，不证明已保存，也不授予身份或权限。载入后仍需明确恢复和重试。</p><details><summary>完整文件内容</summary><pre>{JSON.stringify(imported,null,2)}</pre></details><button type="button" disabled={!active||blocked} onClick={()=>{if(pendingRef.current)return;retain({entry:imported,epoch:null,client:null});setImported(null);setStage(null);}}>载入为待恢复原命令</button><button type="button" onClick={()=>setImported(null)}>保留当前内容，收起文件</button></aside>}
            {currentCandidate&&<aside><h3>实际候选记录 · {currentCandidate.value.status}</h3><code>{currentCandidate.value.candidateId}</code><p>原键 {currentCandidate.value.applicationId} · 原基线 {currentCandidate.value.baseRevision}/{currentCandidate.value.baseWriteVersion} · 当前观察 {currentCandidate.value.snapshotRevision}/{currentCandidate.value.writeVersion}</p><details><summary>服务端候选详情与回执</summary><pre>{JSON.stringify(currentCandidate.value,null,2)}</pre></details>{currentCandidate.entry.intent.kind==='anchor'&&<button type="button" disabled={!active||blocked} onClick={openCandidate}>进入版本审阅，明确读取实际差异</button>}</aside>}
            {upgradeId&&<section><h3>独立项目升级审阅</h3><code>{upgradeId}</code><button type="button" disabled={!active||reading||writing} onClick={()=>{void readUpgrade();}}>重读这份实际升级与正式双版本</button>{currentUpgrade&&<><p>{currentUpgrade.from} → {currentUpgrade.to} · 候选 {currentUpgrade.candidate.status} · 当前 {currentUpgrade.candidate.snapshotRevision}/{currentUpgrade.candidate.writeVersion}</p><details><summary>完整升级候选详情</summary><pre>{JSON.stringify(currentUpgrade,null,2)}</pre></details><p>升级候选不包含本地锚点内容；不通过跨 Schema 正文比较来冒充升级内容已审查。</p><button type="button" disabled={!active||blocked||!currentHead?.canReview||!currentUpgrade.candidate.canAdopt} onClick={()=>freezeDecision('upgrade_adopt')}>冻结明确采用升级的命令</button><label>拒绝理由<textarea value={reason} maxLength={500} disabled={blocked} onChange={event=>{setReason(event.target.value);changed();}}/></label><button type="button" disabled={!active||blocked||!currentHead?.canReview||!currentUpgrade.candidate.canReject||!reason.trim()} onClick={()=>freezeDecision('upgrade_reject')}>冻结明确拒绝升级的命令</button></>}</section>}
            {receipt&&<details><summary>实际升级决策回执 · {receipt.status}</summary><pre>{JSON.stringify(receipt,null,2)}</pre></details>}
          </>}
          {(reading||writing)&&<p role="status">{writing?'正在确认原操作结果；切换页面不会撤销已发送命令。':'正在读取原记录…'}</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
          <p className="anchor-native-note">待确认命令为独立的本地恢复记录，不含访问凭证；内存记录不会跨窗口关闭保存，请主动导出。没有自动采用或生成任务。</p>
        </section>
        <AnchorCastingWorkspace client={client} identity={identity} generation={generation} projectId={projectId} active={active} blocked={blocked} onOpen={()=>onOpenSection('anchors','native')} onCandidate={onCandidate}/>
        {voiceCasting.pane}
      </div>
      {localDraftPane&&<div hidden={!showLocalDraft}>{localDraftPane}</div>}
    </div>
  </>;
}
