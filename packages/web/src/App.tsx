import { Suspense, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SourcePage, SourceSummary } from '@camery/ingest/contracts';
import { ApiClient, ApiError } from './api.js';
import { createSessionStore } from './session.js';
import { appendPreparedNovel, prepareSourceFile, UploadError } from './uploads.js';
import {createNovelImportPlan,matchNovelImportPlan,type NovelImportPlan} from './novel-import-plan.js';
import {NovelImportRecoveryPane} from './NovelImportRecoveryPane.js';
import { ImportWorkbench } from './ImportWorkbench.js';
import {SourceDirectoryPane} from './SourceDirectoryPane.js';
import type {SourcePreviewSelection,BibleStartSource} from './view-types.js';
import type {SourcePreflightV1} from '@camery/ingest/contracts';
import {SourcePreflightPane} from './SourcePreflightPane.js';
import {bibleSourceFromPreflight} from './bible-source.js';
import {OutlineSourceSelectionSchema,type OutlineSourceSelection} from '@camery/script/outline/http';
import type {OutlineSourceNavigation} from './outline-navigation.js';
import {captureTrendReviewAnswerPreparation} from './trend-review-answer-pending.js';
import type {TrendReviewArchiveNavigation,TrendReviewAnswerNavigation,TrendReviewAnswerConfirmation,TrendReviewReadingNavigation} from './trend-review-navigation.js';
import {captureTrendReviewReadingHandoff,type TrendReviewReadingHandoff} from './trend-review-reading-handoff.js';
import {captureTrendCandidateHandoff,type TrendCandidateHandoff,type TrendCandidateNavigation} from './trend-candidate-handoff.js';
import {captureDirectorReadbackAddress,type DirectorReadbackTarget,type DirectorReadbackNavigation} from './director-plan-readback.js';
import {captureTrendFormalSourceReference,trendFormalSourceFromLine,type TrendFormalSourceReference,type TrendFormalSourceNavigation} from './trend-formal-source-handoff.js';
import type {TrendReviewProgress} from '@camery/ir/trend-review-progress';
import type {TrendReviewAnswerPreparation} from '@camery/ir/trend-review-answer';
import type {AdaptationProductionStartReceipt} from '@camery/ir/adaptation-production-start';
import type {ScreenplayProductionStartReceipt} from '@camery/ir/screenplay-production-start';
import {captureScreenplayProductionRunReference,type ScreenplayGenerationNavigation} from './screenplay-production-navigation.js';
import {captureAdaptationProductionRunReference,type AdaptationProductionRunNavigation,type AdaptationProductionRunReference} from './adaptation-production-navigation.js';
import {captureOutlineProductionSource,type OutlineProductionNavigation} from './outline-production-navigation.js';
import type {OutlineProductionSource} from '@camery/ir/outline-production';
import {captureScreenplayEditorialReference,type ScreenplayEditorialReference} from './screenplay-editorial-navigation.js';
import {captureScreenplayRecordReturnReference,type ScreenplayRecordReturnReference,type ScreenplayRecordNavigation} from './screenplay-record-navigation.js';
import {captureOutlineRecordReturnReference,type OutlineRecordReturnReference,type OutlineRecordNavigation} from './outline-record-navigation.js';
import {captureProductionNativeReference,type ScreenplayProductionNativeReference,type ScreenplayProductionNativeNavigation} from './screenplay-production-native-navigation.js';
import {captureLineCommentNavigationReference,type LineCommentNavigationReference,type LineCommentNavigation} from './line-comment-navigation.js';
import {captureQualitySourceReference,type QualitySourceReference,type OutlineQualityReference} from './quality-source-navigation.js';
import {captureQualityNativeReference,type QualityNativeSourceNavigation} from './quality-native-navigation.js';
import {captureComplianceNativeReference,type ComplianceNativeSourceNavigation} from './compliance-native-navigation.js';
import {captureShootabilityReviewReference,type ShootabilityReviewReference} from './shootability-review-navigation.js';
import type {QualityLaunchReceipt} from '@camery/ir/quality-launch';
import type {SourceWindow} from '@camery/ingest/contracts';
import {exportLineCommentPending,type LineCommentPendingEntry} from './line-comment-pending.js';
import {exportSharedSelectionPending,type SharedSelectionPending} from './shared-selection-pending.js';
import {exportSharedDecisionPending,type SharedDecisionPending} from './shared-decision-pending.js';
import {exportEditorialWaiverPending,type EditorialWaiverPending} from './editorial-waiver-pending.js';
import {exportEditorialResolutionPending,type EditorialResolutionPending} from './editorial-resolution-pending.js';
import {exportEditorialCompliancePending,type EditorialCompliancePending} from './editorial-compliance-pending.js';
import {exportScreenplayReviewPending,type ScreenplayReviewPending} from './screenplay-review-pending.js';
import {exportScreenplayPreparePending,type ScreenplayPreparePending} from './screenplay-prepare-pending.js';
import {exportScreenplayFinalizationPending,type ScreenplayFinalizationPending} from './screenplay-finalization-pending.js';
import {exportScreenplayLedgerPending,type ScreenplayLedgerPending} from './screenplay-ledger-pending.js';
import {exportScreenplayLedgerReviewPending,type ScreenplayLedgerReviewPending} from './screenplay-ledger-review-pending.js';
import {exportLedgerNativePending,type LedgerNativePending} from './ledger-native-pending.js';
import {exportScreenplayGenerationDeliveryPending,type ScreenplayGenerationDeliveryPending} from './screenplay-generation-delivery-pending.js';
import {exportScreenplayLaunchPending,type ScreenplayLaunchPending} from './screenplay-launch-pending.js';
import {ContinuityNextNavigationSchema,type ContinuityNextNavigation} from '@camery/ir/continuity-next-episode';
import {exportCrewAnswerPending,parseCrewAnswerPendingFile,CREW_ANSWER_PENDING_FILE_BYTES,type CrewAnswerPending} from './crew-answer-pending.js';
import './crew-answer-recovery-styles.css';
import {captureWorkbenchAgentCommentOffer,type WorkbenchAgentCommentOffer,type WorkbenchAgentCommentOfferValue} from './workbench/agent/comment-handoff.js';
import {captureCompensationTarget,type CompensationTarget,type CompensationNavigation} from './workbench/agent/undo-data.js';
import {captureAnchorRootOffer,captureAnchorCandidateNavigation,type AnchorRootOffer,type AnchorCandidateNavigation} from './anchor-native-pending.js';
import {messageFor,type WorkbenchTab} from './app/messages.js';
import {
  CREW_SUBTABS,
  EDITORIAL_SUBTABS,
  TREND_REVIEW_SUBTABS,
  TRENDS_SUBTABS,
  type AnchorSubTab,
  type CrewSubTab,
  type DirectorSubTab,
  type EditorialSubTab,
  type TrendReviewSubTab,
  type TrendsSubTab,
} from './app/navigation.js';
import {PendingRecoveryBanner} from './app/PendingRecoveryBanner.js';
import {StudioShell} from './app/StudioShell.js';
import {SubTabBar} from './app/SubTabBar.js';
import {
  AdaptationProductionPane, AdaptationProductionStartWorkspace, AnchorNativeWorkspace, AnchorWorkbench,
  BiblePane, ComplianceLaunchWorkspace, CrewBudgetPane, CrewPane, DevelopmentPane, EditorialReviewPane,
  FormalScriptPane, LineCommentsPane, OutlinePane, ProjectGuidePane, QualityLaunchWorkspace,
  QualityRelayWorkspace, QualityReviewTaskWorkspace, ScreenplayProductionPane, ScreenplayProductionStartWorkspace,
  ShootabilityPane, TrendArchivePane, TrendBatchPreparePane, TrendDataPane, TrendHealthPane,
  TrendIntakePane, TrendQuestionInboxPane, TrendReviewAnswerWorkspace, TrendReviewPane,
  TrendReviewStartWorkspace, VersionComparePane,
} from './app/panes.js';
import type { UploadFormat } from './view-types.js';

const session = createSessionStore();

export function App() {
  const state = useStore(session); const cache = useQueryClient();
  const [projectId,setProject] = useState(''); const [format,setFormat] = useState<UploadFormat>('novel');
  const scope=`${state.generation}:${projectId}`;
  const [anchorRootOffer,setAnchorRootOffer]=useState<{scope:string;client:ApiClient;value:AnchorRootOffer}|null>(null);
  const [anchorCandidateNavigation,setAnchorCandidateNavigation]=useState<{scope:string;client:ApiClient;value:AnchorCandidateNavigation}|null>(null);
  const [directorReadbackNavigation,setDirectorReadbackNavigation]=useState<{scope:string;client:ApiClient;value:DirectorReadbackNavigation}|null>(null);
  const [productionBatchNavigation,setProductionBatchNavigation]=useState<{scope:string;client:ApiClient;receipt:ScreenplayProductionStartReceipt;token:string}|null>(null);
  const [productionRunNavigation,setProductionRunNavigation]=useState<(ScreenplayGenerationNavigation&{scope:string;client:ApiClient})|null>(null);
  const [screenplayRecordNavigation,setScreenplayRecordNavigation]=useState<(ScreenplayRecordNavigation&{scope:string;client:ApiClient})|null>(null);
  const [outlineRecordNavigation,setOutlineRecordNavigation]=useState<(OutlineRecordNavigation&{scope:string;client:ApiClient})|null>(null);
  const [productionNativeNavigation,setProductionNativeNavigation]=useState<(ScreenplayProductionNativeNavigation&{scope:string;client:ApiClient})|null>(null);
  const [lineCommentNavigation,setLineCommentNavigation]=useState<(LineCommentNavigation&{scope:string;client:ApiClient})|null>(null);
  const [agentCommentOffer,setAgentCommentOffer]=useState<{scope:string;client:ApiClient;value:WorkbenchAgentCommentOffer}|null>(null);
  const [compensationNavigation,setCompensationNavigation]=useState<{scope:string;client:ApiClient;value:CompensationNavigation}|null>(null);
  const [adaptationRunNavigation,setAdaptationRunNavigation]=useState<(AdaptationProductionRunNavigation&{scope:string;client:ApiClient})|null>(null);
  const [adaptationBatchNavigation,setAdaptationBatchNavigation]=useState<{scope:string;client:ApiClient;receipt:AdaptationProductionStartReceipt;token:string}|null>(null);
  const [trendArchiveNavigation,setTrendArchiveNavigation]=useState<(TrendReviewArchiveNavigation&{scope:string;client:ApiClient})|null>(null);
  const [trendReadingNavigation,setTrendReadingNavigation]=useState<(TrendReviewReadingNavigation&{scope:string;client:ApiClient})|null>(null);
  const [trendCandidateNavigation,setTrendCandidateNavigation]=useState<(TrendCandidateNavigation&{scope:string;client:ApiClient})|null>(null);
  const [trendFormalSourceNavigation,setTrendFormalSourceNavigation]=useState<(TrendFormalSourceNavigation&{scope:string;client:ApiClient})|null>(null);
  const [trendAnswerNavigation,setTrendAnswerNavigation]=useState<(TrendReviewAnswerNavigation&{scope:string;client:ApiClient})|null>(null);
  const [trendAnswerConfirmation,setTrendAnswerConfirmation]=useState<(TrendReviewAnswerConfirmation&{scope:string;client:ApiClient})|null>(null);
  const [screenplayOutlineNavigation,setScreenplayOutlineNavigation]=useState<(OutlineProductionNavigation&{scope:string;client:ApiClient})|null>(null);
  const [pendingLineComment,setPendingLineComment]=useState<{scope:string;projectId:string;tenantId:string|null;userId:string|null;entry:LineCommentPendingEntry;detached:boolean}|null>(null);
  const recoveringLineComment=!!pendingLineComment&&(pendingLineComment.detached||pendingLineComment.scope!==scope);
  const retainLineComment=(entry:LineCommentPendingEntry|null)=>setPendingLineComment(current=>entry?{scope,projectId,tenantId:state.identity?.tenantId??null,userId:state.identity?.userId??null,entry,detached:current?.scope===scope?current.detached:false}:current?.scope===scope?null:current);
  const [pendingVersionSelection,setPendingVersionSelection]=useState<{scope:string;projectId:string;tenantId:string|null;userId:string|null;entry:SharedSelectionPending;detached:boolean}|null>(null);
  const recoveringVersionSelection=!!pendingVersionSelection&&(pendingVersionSelection.detached||pendingVersionSelection.scope!==scope);
  const retainVersionSelection=(entry:SharedSelectionPending|null)=>setPendingVersionSelection(current=>entry?{scope,projectId,tenantId:state.identity?.tenantId??null,userId:state.identity?.userId??null,entry,detached:current?.scope===scope?current.detached:false}:current?.scope===scope?null:current);
  const [pendingCandidateDecision,setPendingCandidateDecision]=useState<{scope:string;projectId:string;tenantId:string|null;userId:string|null;entry:SharedDecisionPending;detached:boolean}|null>(null);
  const recoveringCandidateDecision=!!pendingCandidateDecision&&(pendingCandidateDecision.detached||pendingCandidateDecision.scope!==scope);
  const retainCandidateDecision=(entry:SharedDecisionPending|null)=>setPendingCandidateDecision(current=>entry?{scope,projectId,tenantId:state.identity?.tenantId??null,userId:state.identity?.userId??null,entry,detached:current?.scope===scope?current.detached:false}:current?.scope===scope?null:current);
  const [pendingEditorialWaiver,setPendingEditorialWaiver]=useState<{scope:string;projectId:string;tenantId:string|null;userId:string|null;entry:EditorialWaiverPending;detached:boolean}|null>(null);
  const recoveringEditorialWaiver=!!pendingEditorialWaiver&&(pendingEditorialWaiver.detached||pendingEditorialWaiver.scope!==scope);
  const retainEditorialWaiver=(entry:EditorialWaiverPending|null)=>setPendingEditorialWaiver(current=>entry?{scope,projectId,tenantId:state.identity?.tenantId??null,userId:state.identity?.userId??null,entry,detached:current?.scope===scope?current.detached:false}:current?.scope===scope?null:current);
  const [pendingEditorialResolution,setPendingEditorialResolution]=useState<{scope:string;projectId:string;tenantId:string|null;userId:string|null;entry:EditorialResolutionPending;detached:boolean}|null>(null);
  const recoveringEditorialResolution=!!pendingEditorialResolution&&(pendingEditorialResolution.detached||pendingEditorialResolution.scope!==scope);
  const retainEditorialResolution=(entry:EditorialResolutionPending|null)=>setPendingEditorialResolution(current=>entry?{scope,projectId,tenantId:state.identity?.tenantId??null,userId:state.identity?.userId??null,entry,detached:current?.scope===scope?current.detached:false}:current?.scope===scope?null:current);
  const [pendingEditorialCompliance,setPendingEditorialCompliance]=useState<{scope:string;projectId:string;tenantId:string|null;userId:string|null;entry:EditorialCompliancePending;detached:boolean}|null>(null);
  const recoveringEditorialCompliance=!!pendingEditorialCompliance&&(pendingEditorialCompliance.detached||pendingEditorialCompliance.scope!==scope);
  const retainEditorialCompliance=(entry:EditorialCompliancePending|null)=>setPendingEditorialCompliance(current=>entry?{scope,projectId,tenantId:state.identity?.tenantId??null,userId:state.identity?.userId??null,entry,detached:current?.scope===scope?current.detached:false}:current?.scope===scope?null:current);
  const [pendingScreenplayReview,setPendingScreenplayReview]=useState<{scope:string;projectId:string;tenantId:string|null;userId:string|null;entry:ScreenplayReviewPending;detached:boolean}|null>(null);
  const recoveringScreenplayReview=!!pendingScreenplayReview&&(pendingScreenplayReview.detached||pendingScreenplayReview.scope!==scope);
  const retainScreenplayReview=(entry:ScreenplayReviewPending|null)=>setPendingScreenplayReview(current=>entry?{scope,projectId,tenantId:state.identity?.tenantId??null,userId:state.identity?.userId??null,entry,detached:current?.scope===scope?current.detached:false}:current?.scope===scope?null:current);
  type PrepareMirror={scope:string;projectId:string;tenantId:string;userId:string;entry:ScreenplayPreparePending;detached:boolean};
  const [pendingScreenplayPrepare,setPendingScreenplayPrepare]=useState<PrepareMirror|null>(null),[prepareRecoveryError,setPrepareRecoveryError]=useState('');
  const prepareMirror=useRef<PrepareMirror|null>(null),prepareBinding=useRef({scope,projectId,client:state.client,tenantId:state.identity?.tenantId,userId:state.identity?.userId});
  prepareBinding.current={scope,projectId,client:state.client,tenantId:state.identity?.tenantId,userId:state.identity?.userId};
  function navigateTrendArchive(progress:TrendReviewProgress){const binding=prepareBinding.current,actual=state.client,saved=progress.receipt;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||saved.tenantId!==state.identity.tenantId||saved.projectKey!==projectId||saved.subjectId!==state.identity.userId||progress.taskState!=='recorded'||progress.reportState!=='available'||!progress.report||progress.report.taskId!==saved.taskId)return;setTrendArchiveNavigation(previous=>({scope,client:actual,progress,sequence:(previous?.sequence??0)+1}));setTrendReviewSub('archive');setTab('trend-reviews');}
  function navigateTrendFormalSource(input:TrendFormalSourceReference){const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||input.tenantId!==state.identity.tenantId||input.projectKey!==projectId||input.subjectId!==state.identity.userId)return;const reference=captureTrendFormalSourceReference(input);setTrendFormalSourceNavigation(previous=>({reference,scope,client:actual,sequence:(previous?.sequence??0)+1}));setTrendReviewSub('workflow');setTab('trend-reviews');}
  function navigateTrendFormalLine(input:LineCommentNavigationReference){navigateTrendFormalSource(trendFormalSourceFromLine(input));}
  function navigateTrendCandidate(input:Readonly<TrendCandidateHandoff>){const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||input.tenantId!==state.identity.tenantId||input.projectKey!==projectId||input.userId!==state.identity.userId)return;const selection=captureTrendCandidateHandoff(input);setTrendCandidateNavigation(previous=>({selection,scope,client:actual,sequence:(previous?.sequence??0)+1}));setTrendReviewSub('workflow');setTab('trend-reviews');}
  function navigateDirectorReadback(input:DirectorReadbackTarget){const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;const target=captureDirectorReadbackAddress(input);if(target.scope.tenantId!==state.identity.tenantId||target.scope.userId!==state.identity.userId||target.scope.projectId!==projectId)return;setDirectorReadbackNavigation(previous=>({scope,client:actual,value:{target,sequence:(previous?.value.sequence??0)+1}}));setDirectorSub('staging');setTab('director');}

  function navigateTrendReading(input:TrendReviewReadingHandoff){const binding=prepareBinding.current,actual=state.client,header=input.header;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||header.tenantId!==state.identity.tenantId||header.projectKey!==projectId||header.subjectId!==state.identity.userId)return;const carried=captureTrendReviewReadingHandoff(input);setTrendReadingNavigation(previous=>({...carried,scope,client:actual,sequence:(previous?.sequence??0)+1}));setTrendReviewSub('archive');setTab('trend-reviews');}
  function navigateTrendAnswer(input:TrendReviewAnswerPreparation){const binding=prepareBinding.current,actual=state.client,saved=input.receipt;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||saved.tenantId!==state.identity.tenantId||saved.projectKey!==projectId||saved.subjectId!==state.identity.userId)return;const preparation=captureTrendReviewAnswerPreparation(input);setTrendAnswerNavigation(previous=>({scope,client:actual,preparation,sequence:(previous?.sequence??0)+1}));setTrendReviewSub('workflow');setTab('trend-reviews');}
  const savePrepareMirror=(value:PrepareMirror|null)=>{prepareMirror.current=value;setPendingScreenplayPrepare(value);};
  const recoveringScreenplayPrepare=!!pendingScreenplayPrepare&&(pendingScreenplayPrepare.detached||pendingScreenplayPrepare.scope!==scope||pendingScreenplayPrepare.projectId!==projectId||pendingScreenplayPrepare.tenantId!==state.identity?.tenantId||pendingScreenplayPrepare.userId!==state.identity?.userId);
  const retainScreenplayPrepare=(entry:ScreenplayPreparePending|null)=>{const binding=prepareBinding.current,saved=prepareMirror.current;if(binding.scope!==scope||binding.client!==state.client||binding.projectId!==projectId||!binding.tenantId||!binding.userId||binding.tenantId!==state.identity?.tenantId||binding.userId!==state.identity?.userId||saved?.detached||saved&&saved.scope!==scope)return;if(entry){if(saved&&saved.entry!==entry)return;savePrepareMirror({scope,projectId,tenantId:binding.tenantId,userId:binding.userId,entry,detached:false});}else if(saved?.scope===scope)savePrepareMirror(null);};
  type CrewAnswerMirror={scope:string;entry:CrewAnswerPending;detached:boolean;fileName:string|null};
  type FinalizationMirror={scope:string;projectId:string;tenantId:string;userId:string;entry:ScreenplayFinalizationPending;detached:boolean};
  const [pendingFinalization,setPendingFinalization]=useState<FinalizationMirror|null>(null),[finalizationRecoveryError,setFinalizationRecoveryError]=useState(''),[nativeCandidateHint,setNativeCandidateHint]=useState<{scope:string;projectId:string;candidateId:string}|null>(null);
  const finalizationMirror=useRef<FinalizationMirror|null>(null);
  const saveFinalizationMirror=(value:FinalizationMirror|null)=>{finalizationMirror.current=value;setPendingFinalization(value);};
  const recoveringFinalization=!!pendingFinalization&&(pendingFinalization.detached||pendingFinalization.scope!==scope||pendingFinalization.projectId!==projectId||pendingFinalization.tenantId!==state.identity?.tenantId||pendingFinalization.userId!==state.identity?.userId);
  const retainFinalization=(entry:ScreenplayFinalizationPending|null)=>{const binding=prepareBinding.current,saved=finalizationMirror.current;if(binding.scope!==scope||binding.client!==state.client||binding.projectId!==projectId||!binding.tenantId||!binding.userId||binding.tenantId!==state.identity?.tenantId||binding.userId!==state.identity?.userId||saved?.detached||saved&&saved.scope!==scope)return;if(entry){if(saved&&saved.entry!==entry)return;saveFinalizationMirror({scope,projectId,tenantId:binding.tenantId,userId:binding.userId,entry,detached:false});}else if(saved?.scope===scope)saveFinalizationMirror(null);};
  const [pendingCrewAnswer,setPendingCrewAnswer]=useState<CrewAnswerMirror|null>(null),[crewRecoveryError,setCrewRecoveryError]=useState('');
  type LedgerMirror={scope:string;projectId:string;tenantId:string;userId:string;entry:ScreenplayLedgerPending;detached:boolean};
  const [pendingLedger,setPendingLedger]=useState<LedgerMirror|null>(null),[ledgerRecoveryError,setLedgerRecoveryError]=useState('');
  const ledgerMirror=useRef<LedgerMirror|null>(null);
  const saveLedgerMirror=(value:LedgerMirror|null)=>{ledgerMirror.current=value;setPendingLedger(value);};
  const recoveringLedger=!!pendingLedger&&(pendingLedger.detached||pendingLedger.scope!==scope||pendingLedger.projectId!==projectId||pendingLedger.tenantId!==state.identity?.tenantId||pendingLedger.userId!==state.identity?.userId);
  const retainLedger=(entry:ScreenplayLedgerPending|null)=>{const binding=prepareBinding.current,saved=ledgerMirror.current;if(binding.scope!==scope||binding.client!==state.client||binding.projectId!==projectId||!binding.tenantId||!binding.userId||binding.tenantId!==state.identity?.tenantId||binding.userId!==state.identity?.userId||saved?.detached||saved&&saved.scope!==scope)return;if(entry){if(saved&&saved.entry!==entry)return;saveLedgerMirror({scope,projectId,tenantId:binding.tenantId,userId:binding.userId,entry,detached:false});}else if(saved?.scope===scope)saveLedgerMirror(null);};
  const pendingCrewAnswerRef=useRef<CrewAnswerMirror|null>(null),crewBinding=useRef({scope,projectId,client:state.client,tenantId:state.identity?.tenantId,userId:state.identity?.userId});
  type LedgerReviewMirror={scope:string;projectId:string;tenantId:string;userId:string;entry:ScreenplayLedgerReviewPending;detached:boolean};
  const [pendingLedgerReview,setPendingLedgerReview]=useState<LedgerReviewMirror|null>(null),[ledgerReviewRecoveryError,setLedgerReviewRecoveryError]=useState('');
  const ledgerReviewMirror=useRef<LedgerReviewMirror|null>(null);
  const saveLedgerReviewMirror=(value:LedgerReviewMirror|null)=>{ledgerReviewMirror.current=value;setPendingLedgerReview(value);};
  const recoveringLedgerReview=!!pendingLedgerReview&&(pendingLedgerReview.detached||pendingLedgerReview.scope!==scope||pendingLedgerReview.projectId!==projectId||pendingLedgerReview.tenantId!==state.identity?.tenantId||pendingLedgerReview.userId!==state.identity?.userId);
  const retainLedgerReview=(entry:ScreenplayLedgerReviewPending|null)=>{const binding=prepareBinding.current,saved=ledgerReviewMirror.current;if(binding.scope!==scope||binding.client!==state.client||binding.projectId!==projectId||!binding.tenantId||!binding.userId||binding.tenantId!==state.identity?.tenantId||binding.userId!==state.identity?.userId||saved?.detached||saved&&saved.scope!==scope)return;if(entry){if(saved&&saved.entry!==entry)return;saveLedgerReviewMirror({scope,projectId,tenantId:binding.tenantId,userId:binding.userId,entry,detached:false});}else if(saved?.scope===scope)saveLedgerReviewMirror(null);};
  type LedgerNativeMirror={scope:string;projectId:string;tenantId:string;userId:string;entry:LedgerNativePending;detached:boolean};
  const [pendingLedgerNative,setPendingLedgerNative]=useState<LedgerNativeMirror|null>(null),[ledgerNativeRecoveryError,setLedgerNativeRecoveryError]=useState('');
  const ledgerNativeMirror=useRef<LedgerNativeMirror|null>(null);
  const saveLedgerNativeMirror=(value:LedgerNativeMirror|null)=>{ledgerNativeMirror.current=value;setPendingLedgerNative(value);};
  const recoveringLedgerNative=!!pendingLedgerNative&&(pendingLedgerNative.detached||pendingLedgerNative.scope!==scope||pendingLedgerNative.projectId!==projectId||pendingLedgerNative.tenantId!==state.identity?.tenantId||pendingLedgerNative.userId!==state.identity?.userId);
  const retainLedgerNative=(entry:LedgerNativePending|null)=>{const binding=prepareBinding.current,saved=ledgerNativeMirror.current;if(binding.scope!==scope||binding.client!==state.client||binding.projectId!==projectId||!binding.tenantId||!binding.userId||binding.tenantId!==state.identity?.tenantId||binding.userId!==state.identity?.userId||saved?.detached||saved&&saved.scope!==scope)return;if(entry){if(saved&&saved.entry!==entry)return;saveLedgerNativeMirror({scope,projectId,tenantId:binding.tenantId,userId:binding.userId,entry,detached:false});}else if(saved?.scope===scope)saveLedgerNativeMirror(null);};
  type GenerationDeliveryMirror={scope:string;projectId:string;tenantId:string;userId:string;entry:ScreenplayGenerationDeliveryPending;detached:boolean};
  const [pendingGenerationDelivery,setPendingGenerationDelivery]=useState<GenerationDeliveryMirror|null>(null),[generationDeliveryRecoveryError,setGenerationDeliveryRecoveryError]=useState('');
  const generationDeliveryMirror=useRef<GenerationDeliveryMirror|null>(null);
  const saveGenerationDeliveryMirror=(value:GenerationDeliveryMirror|null)=>{generationDeliveryMirror.current=value;setPendingGenerationDelivery(value);};
  const recoveringGenerationDelivery=!!pendingGenerationDelivery&&(pendingGenerationDelivery.detached||pendingGenerationDelivery.scope!==scope||pendingGenerationDelivery.projectId!==projectId||pendingGenerationDelivery.tenantId!==state.identity?.tenantId||pendingGenerationDelivery.userId!==state.identity?.userId);
  const retainGenerationDelivery=(entry:ScreenplayGenerationDeliveryPending|null)=>{const binding=prepareBinding.current,saved=generationDeliveryMirror.current;if(binding.scope!==scope||binding.client!==state.client||binding.projectId!==projectId||!binding.tenantId||!binding.userId||binding.tenantId!==state.identity?.tenantId||binding.userId!==state.identity?.userId||saved?.detached||saved&&saved.scope!==scope)return;if(entry){if(saved&&saved.entry!==entry)return;saveGenerationDeliveryMirror({scope,projectId,tenantId:binding.tenantId,userId:binding.userId,entry,detached:false});}else if(saved?.scope===scope)saveGenerationDeliveryMirror(null);};
  type LaunchMirror={scope:string;projectId:string;tenantId:string;userId:string;entry:ScreenplayLaunchPending;detached:boolean};
  const [pendingLaunch,setPendingLaunch]=useState<LaunchMirror|null>(null),[launchRecoveryError,setLaunchRecoveryError]=useState('');
  const launchMirror=useRef<LaunchMirror|null>(null);
  const saveLaunchMirror=(value:LaunchMirror|null)=>{launchMirror.current=value;setPendingLaunch(value);};
  const recoveringLaunch=!!pendingLaunch&&(pendingLaunch.detached||pendingLaunch.scope!==scope||pendingLaunch.projectId!==projectId||pendingLaunch.tenantId!==state.identity?.tenantId||pendingLaunch.userId!==state.identity?.userId);
  const retainLaunch=(entry:ScreenplayLaunchPending|null)=>{const binding=prepareBinding.current,saved=launchMirror.current;if(binding.scope!==scope||binding.client!==state.client||binding.projectId!==projectId||!binding.tenantId||!binding.userId||binding.tenantId!==state.identity?.tenantId||binding.userId!==state.identity?.userId||saved?.detached||saved&&saved.scope!==scope)return;if(entry){if(saved&&saved.entry!==entry)return;saveLaunchMirror({scope,projectId,tenantId:binding.tenantId,userId:binding.userId,entry,detached:false});}else if(saved?.scope===scope)saveLaunchMirror(null);};
  const [nextEpisodeHint,setNextEpisodeHint]=useState<{scope:string;projectId:string;tenantId:string;userId:string;target:ContinuityNextNavigation}|null>(null);
  const navigateNextEpisode=(target:ContinuityNextNavigation)=>{const binding=prepareBinding.current,parsed=ContinuityNextNavigationSchema.safeParse(target);if(!parsed.success||binding.scope!==scope||binding.client!==state.client||binding.projectId!==projectId||!binding.tenantId||!binding.userId||binding.tenantId!==state.identity?.tenantId||binding.userId!==state.identity?.userId)return;setProductionRunNavigation(null);setNextEpisodeHint({scope,projectId,tenantId:binding.tenantId,userId:binding.userId,target:parsed.data});setTab('formal-script');};
  const currentNextEpisodeNavigation=nextEpisodeHint?.scope===scope&&nextEpisodeHint.projectId===projectId&&nextEpisodeHint.tenantId===state.identity?.tenantId&&nextEpisodeHint.userId===state.identity?.userId?nextEpisodeHint.target:undefined;
  crewBinding.current={scope,projectId,client:state.client,tenantId:state.identity?.tenantId,userId:state.identity?.userId};
  const saveCrewAnswerMirror=(value:CrewAnswerMirror|null)=>{pendingCrewAnswerRef.current=value;setPendingCrewAnswer(value);};
  const recoveringCrewAnswer=!!pendingCrewAnswer&&(pendingCrewAnswer.detached||pendingCrewAnswer.scope!==scope||pendingCrewAnswer.entry.projectId!==projectId||pendingCrewAnswer.entry.tenantId!==state.identity?.tenantId||pendingCrewAnswer.entry.userId!==state.identity?.userId);
  const canRestoreCrewAnswer=!!pendingCrewAnswer&&!!state.client&&pendingCrewAnswer.entry.projectId===projectId&&pendingCrewAnswer.entry.tenantId===state.identity?.tenantId&&pendingCrewAnswer.entry.userId===state.identity?.userId;
  const retainCrewAnswer=(entry:CrewAnswerPending|null)=>{
    const actual=crewBinding.current;
    if(session.getState().generation!==state.generation)return;
    if(actual.scope!==scope||actual.projectId!==projectId||actual.client!==state.client||actual.tenantId!==state.identity?.tenantId||actual.userId!==state.identity?.userId)return;
    const saved=pendingCrewAnswerRef.current;if(saved?.detached||saved&&saved.scope!==scope)return;
    if(entry){if(entry.projectId!==projectId||entry.tenantId!==actual.tenantId||entry.userId!==actual.userId||saved&&saved.entry!==entry)return;saveCrewAnswerMirror({scope,entry,detached:false,fileName:saved?.fileName??null});}
    else if(saved?.scope===scope)saveCrewAnswerMirror(null);
  };
  const detachCrewAnswer=()=>{const saved=pendingCrewAnswerRef.current;if(saved&&!saved.detached)saveCrewAnswerMirror({...saved,detached:true});};
  const [crewFileLoading,setCrewFileLoading]=useState(false),[crewFileError,setCrewFileError]=useState('');
  const crewFileReader=useRef<FileReader|null>(null),crewFileEpoch=useRef(0),crewFileAlive=useRef(true);
  const cancelCrewFile=()=>{crewFileEpoch.current++;crewFileReader.current?.abort();crewFileReader.current=null;if(crewFileAlive.current)setCrewFileLoading(false);};
  useEffect(()=>{crewFileAlive.current=true;return()=>{crewFileAlive.current=false;crewFileEpoch.current++;crewFileReader.current?.abort();crewFileReader.current=null;};},[]);
  const openCrewAnswerFile=async(file:File)=>{
    if(pendingCrewAnswerRef.current){setCrewFileError('现有原命令仍保留，请先导出并明确处理，不能用文件替换。');return;}
    cancelCrewFile();const ticket=crewFileEpoch.current;setCrewFileLoading(true);setCrewFileError('');let reader:FileReader|null=null;
    const current=()=>crewFileAlive.current&&crewFileEpoch.current===ticket;
    try{
      if(file.size<1)throw new ApiError('INVALID_REQUEST');if(file.size>CREW_ANSWER_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
      reader=new FileReader();crewFileReader.current=reader;
      const bytes=await new Promise<ArrayBuffer>((resolve,reject)=>{const source=reader!;source.onload=()=>source.result instanceof ArrayBuffer?resolve(source.result):reject(new ApiError('READ_FAILED'));source.onerror=()=>reject(new ApiError('READ_FAILED'));source.onabort=()=>reject(new ApiError('CANCELLED'));source.readAsArrayBuffer(file);});
      if(!current())return;if(pendingCrewAnswerRef.current)throw new ApiError('PENDING_EXISTS');
      const entry=await parseCrewAnswerPendingFile(new Uint8Array(bytes),undefined,current);if(!current())return;
      if(pendingCrewAnswerRef.current)throw new ApiError('PENDING_EXISTS');
      // Imported intent stays detached even when the currently connected identity happens to match.
      saveCrewAnswerMirror({scope:crewBinding.current.scope,entry,detached:true,fileName:file.name});setCrewRecoveryError('');
    }catch(problem){if(current()&&!(problem instanceof ApiError&&problem.code==='CANCELLED'))setCrewFileError(problem instanceof ApiError&&problem.code==='INPUT_LIMIT'?'恢复文件最多 2 MiB，完整原命令还须符合原数据上限；没有截断或替换现有内容。':problem instanceof ApiError&&problem.code==='PENDING_QUESTION_MISMATCH'?'文件中的原问题内容与问题摘要不一致，请保留源文件并选择原始导出。':problem instanceof ApiError&&problem.code==='HASH_FAILED'?'当前页面无法读取原问题摘要；文件未导入，请使用可提供本地摘要计算的页面环境。':problem instanceof ApiError&&problem.code==='PENDING_EXISTS'?'读取期间已有原命令需要处理，本文件没有覆盖它。':'文件未打开。请选择完整的 UTF-8 Question 待确认命令导出，不使用问题全文或服务端回执替代。');}
    finally{if(crewFileReader.current===reader)crewFileReader.current=null;if(current())setCrewFileLoading(false);}
  };
  const detachPendingCommands=()=>{const launch=launchMirror.current;if(launch)saveLaunchMirror({...launch,detached:true});const delivery=generationDeliveryMirror.current;if(delivery)saveGenerationDeliveryMirror({...delivery,detached:true});const native=ledgerNativeMirror.current;if(native)saveLedgerNativeMirror({...native,detached:true});const review=ledgerReviewMirror.current;if(review)saveLedgerReviewMirror({...review,detached:true});const ledger=ledgerMirror.current;if(ledger)saveLedgerMirror({...ledger,detached:true});const finalization=finalizationMirror.current;if(finalization)saveFinalizationMirror({...finalization,detached:true});const preparation=prepareMirror.current;if(preparation)savePrepareMirror({...preparation,detached:true});detachCrewAnswer();setPendingLineComment(current=>current?{...current,detached:true}:null);setPendingVersionSelection(current=>current?{...current,detached:true}:null);setPendingCandidateDecision(current=>current?{...current,detached:true}:null);setPendingEditorialWaiver(current=>current?{...current,detached:true}:null);setPendingEditorialResolution(current=>current?{...current,detached:true}:null);setPendingEditorialCompliance(current=>current?{...current,detached:true}:null);setPendingScreenplayReview(current=>current?{...current,detached:true}:null);};
  const [navigation,setNavigation]=useState<{scope:string;tab:WorkbenchTab;visited:readonly WorkbenchTab[]}>({scope:'',tab:'sources',visited:[]});
  const [anchorSub,setAnchorSub]=useState<AnchorSubTab>('native');
  const [directorSub,setDirectorSub]=useState<DirectorSubTab>('storyboard');
  const [crewSub,setCrewSub]=useState<CrewSubTab>('issues');
  const [editorialSub,setEditorialSub]=useState<EditorialSubTab>('records');
  const [trendsSub,setTrendsSub]=useState<TrendsSubTab>('live');
  const [trendReviewSub,setTrendReviewSub]=useState<TrendReviewSubTab>('workflow');
  // Scope is checked during render, before any child can schedule a request for a new identity/project.
  const tab=navigation.scope===scope?navigation.tab:'sources';
  const hasVisited=(pane:WorkbenchTab)=>tab===pane||navigation.scope===scope&&navigation.visited.includes(pane);
  const setTab=(next:WorkbenchTab)=>setNavigation(current=>{
    const visited=current.scope===scope?current.visited:[];
    return {scope,tab:next,visited:next==='sources'||visited.includes(next)?visited:[...visited,next]};
  });
  const selectTab=(next:WorkbenchTab,subTab?:string)=>{
    if(next==='anchors'&&(subTab==='native'||subTab==='appearance'||subTab==='local'))setAnchorSub(subTab);
    else if(next==='director'&&(subTab==='storyboard'||subTab==='staging'||subTab==='generation'))setDirectorSub(subTab);
    else if(next==='crew'&&(subTab==='issues'||subTab==='production'||subTab==='budget'))setCrewSub(subTab);
    else if(next==='editorial'&&(subTab==='records'||subTab==='launch'||subTab==='relay'))setEditorialSub(subTab);
    else if(next==='trends'&&(subTab==='live'||subTab==='local'))setTrendsSub(subTab);
    else if(next==='trend-reviews'&&(subTab==='workflow'||subTab==='archive'))setTrendReviewSub(subTab);
    setTab(next);
  };
  const openAnchorOrDirector=(section:'anchors'|'director',subTab?:AnchorSubTab|DirectorSubTab)=>{
    if(section==='anchors'&&(subTab==='native'||subTab==='appearance'||subTab==='local'))setAnchorSub(subTab);
    else if(section==='director'&&(subTab==='storyboard'||subTab==='staging'||subTab==='generation'))setDirectorSub(subTab);
    setTab(section);
  };
  const resetNavigation=()=>setNavigation({scope:'',tab:'sources',visited:[]});
  const [selected,setSelected] = useState<SourceSummary|null>(null); const [offset,setOffset] = useState<number|undefined>();
  const [before,setBefore] = useState<number|undefined>();
  const [sourcePin,setSourcePin]=useState<{scope:string;documentId:string;kind:SourceSummary['kind'];value:SourceWindow}|null>(null);
  const [sourcePreview,setSourcePreview]=useState<{scope:string;selection:SourcePreviewSelection}|null>(null);
  const [novelImportPlan,setNovelImportPlan]=useState<NovelImportPlan|null>(null);
  const [bibleSource,setBibleSource]=useState<{scope:string;source:BibleStartSource}|null>(null);
  const [outlineSourceNavigation,setOutlineSourceNavigation]=useState<{scope:string;value:OutlineSourceNavigation}|null>(null);
  const outlineSourceSequence=useRef(0);
  const [qualityReportNavigation,setQualityReportNavigation]=useState<{scope:string;client:ApiClient;kind:'quality'|'compliance';sequence:number;runId:string;runDigest:string;shootabilityReference?:ShootabilityReviewReference}|null>(null);
  const qualityReportSequence=useRef(0);
  const [editorialSourceNavigation,setEditorialSourceNavigation]=useState<({scope:string;client:ApiClient;sequence:number}&({kind:'quality';reference:QualitySourceReference}|{kind:'compliance';reference:ScreenplayEditorialReference}))|null>(null);
  const editorialSourceSequence=useRef(0);
  const [qualitySourceOffer,setQualitySourceOffer]=useState<({scope:string;client:ApiClient;sequence:number}&({kind:'record';reference:QualitySourceReference}|{kind:'native';reference:QualityNativeSourceNavigation['reference']}))|null>(null);
  const qualityNativeOffer=qualitySourceOffer?.scope===scope&&qualitySourceOffer.client===state.client&&qualitySourceOffer.kind==='native'?qualitySourceOffer:undefined;
  const qualityRecordOffer=qualitySourceOffer?.scope===scope&&qualitySourceOffer.client===state.client&&qualitySourceOffer.kind==='record'?qualitySourceOffer:undefined;
  const [complianceSourceOffer,setComplianceSourceOffer]=useState<({scope:string;client:ApiClient;sequence:number}&({kind:'record';reference:ScreenplayEditorialReference}|{kind:'native';reference:ComplianceNativeSourceNavigation['reference']}))|null>(null);
  const complianceNativeOffer=complianceSourceOffer?.scope===scope&&complianceSourceOffer.client===state.client&&complianceSourceOffer.kind==='native'?complianceSourceOffer:undefined;
  const complianceRecordOffer=complianceSourceOffer?.scope===scope&&complianceSourceOffer.client===state.client&&complianceSourceOffer.kind==='record'?complianceSourceOffer:undefined;
  const [qualityCrewNavigation,setQualityCrewNavigation]=useState<{scope:string;sequence:number;taskId:string}|null>(null);
  const qualityCrewSequence=useRef(0);
  const currentSourcePin=sourcePin?.scope===scope&&sourcePin.documentId===selected?.documentId&&sourcePin.kind===selected?.kind?sourcePin.value:undefined;
  const [busy,setBusy] = useState<string|null>(null); const [progress,setProgress] = useState<number|null>(null);
  const [error,setError] = useState<string|null>(null); const [message,setMessage] = useState<string|null>(null);
  const operation = useRef(0);
  const alive = useRef({ generation: state.generation, projectId }); alive.current = { generation: state.generation, projectId };
  const permission = useQuery({ queryKey:['permission',state.generation,projectId], enabled:!!state.client && !!projectId,
    queryFn:({signal})=>state.client!.access(projectId,signal), retry:false });
  const sources = useInfiniteQuery({ queryKey:['sources',state.generation,projectId], enabled:!!state.client && !!projectId, initialPageParam:undefined as string|undefined,
    queryFn:({signal,pageParam})=>state.client!.list(projectId,pageParam,signal), getNextPageParam:last=>last.nextCursor??undefined, retry:false });
  const reading = useQuery({ queryKey:['source',state.generation,projectId,selected?.kind,selected?.documentId,offset,before,currentSourcePin], enabled:!!state.client && !!projectId && !!selected,
    queryFn:({signal})=>state.client!.read(projectId,selected!.kind,selected!.documentId,offset,signal,before,currentSourcePin), retry:false });
  const page = reading.data ?? null;
  const canImport = permission.data?.permissions.includes('candidate:write') ?? false;

  const clear = () => {
    setOutlineSourceNavigation(null);
    setBibleSource(null);
    setSourcePreview(null);
    detachPendingCommands();
    operation.current++; session.getState().reset(); void cache.cancelQueries(); cache.clear();
    resetNavigation();
    setProject(''); setSelected(null); setOffset(undefined); setBefore(undefined); setBusy(null); setProgress(null); setMessage(null); setError(null);
  };
  const failure = (problem: unknown) => {
    if (problem instanceof ApiError && problem.code === 'CANCELLED' || problem instanceof UploadError && problem.code === 'CANCELLED') return;
    if (problem instanceof ApiError && problem.code === 'UNAUTHENTICATED') clear();
    if (problem instanceof ApiError && problem.code === 'FORBIDDEN') {
      setOutlineSourceNavigation(null);
      setBibleSource(null);
      setSourcePreview(null);
      detachPendingCommands();
      operation.current++; resetNavigation();setProject(''); setSelected(null); setBusy(null); setProgress(null); setMessage(null);
      void cache.cancelQueries(); cache.clear();
    }
    setError(messageFor(problem));
  };
  useEffect(() => {
    if (session.getState().generation !== state.generation || alive.current.projectId !== projectId) return;
    const problem = permission.error ?? sources.error ?? reading.error; if (problem) failure(problem);
  },[permission.error,sources.error,reading.error,state.generation,projectId]);

  const connect = async (token: string) => {
    clear(); const generation = session.getState().generation; setBusy('正在连接工作区');
    try {
      const client = new ApiClient(token.trim()); const identity = await client.me();
      if (session.getState().connected(generation,client,identity)) { setProject(identity.grants[0]?.projectId ?? ''); if (!identity.grants.length) setMessage('此账号尚未加入项目，请联系项目管理员。'); }
    } catch (problem) { if (session.getState().generation === generation) failure(problem); }
    finally { if (session.getState().generation === generation) setBusy(null); }
  };
  const disconnect = async () => {
    const client = state.client; clear(); const generation = session.getState().generation;
    try { await client?.signOut(); } catch { if (session.getState().generation === generation) setError('本机已断开，服务端退出确认失败。'); }
  };
  const chooseProject = (id: string) => {
    setOutlineSourceNavigation(null);
    setBibleSource(null);
    setSourcePreview(null);
    detachPendingCommands();
    resetNavigation();
    operation.current++; setProject(id); setSelected(null); setOffset(undefined); setBefore(undefined); setError(null); setMessage(null); setBusy(null); setProgress(null);
  };
  const chooseSource = (source: SourceSummary) => { operation.current++;setBibleSource(null);setSourcePin(null); setSelected(source); setOffset(undefined); setBefore(undefined); setError(null); setMessage(null); };
  const continueSource = (value:SourcePreflightV1) => {
    if(!state.client||!page||busy||page.documentId!==value.sourceRef.documentId||page.kind!==value.sourceRef.kind||page.revision!==value.sourceRef.revision||page.sourceDigest!==value.sourceRef.sourceDigest)return;
    const source=bibleSourceFromPreflight(value);
    if(!source){setError('当前范围无法带入故事档案，请重新读取下一步条件。');return;}
    setBibleSource({scope,source});setTab('bible');
  };
  const navigateOutlineSource = (input:OutlineSourceSelection) => {
    if(!state.client||!projectId||session.getState().generation!==state.generation||alive.current.projectId!==projectId)return;
    const parsed=OutlineSourceSelectionSchema.safeParse(input);
    if(!parsed.success){setError('来源信息不完整，请返回原审阅记录重新读取。');return;}
    setOutlineSourceNavigation({scope,value:{sequence:++outlineSourceSequence.current,source:Object.freeze(parsed.data)}});setTab('outline');
  };
  const navigateAdaptationRun=(input:AdaptationProductionRunReference)=>{
    const binding=prepareBinding.current,actual=state.client;
    if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureAdaptationProductionRunReference(input);
    if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    if(reference.kind==='outline')setOutlineRecordNavigation(null);setAdaptationRunNavigation(previous=>({scope,client:actual,reference,sequence:(previous?.sequence??0)+1}));setTab(reference.kind==='bible'?'bible':'outline');
  };
  const navigateOutlineProduction=(input:OutlineProductionSource)=>{
    const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureOutlineProductionSource(input);if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    const origin=adaptationRunNavigation?.scope===scope&&adaptationRunNavigation.client===actual&&adaptationRunNavigation.reference.kind==='outline'?adaptationRunNavigation.reference:null;
    const upstream=origin&&origin.tenantId===reference.tenantId&&origin.projectKey===reference.projectKey&&origin.subjectId===reference.subjectId&&origin.runId===reference.run.id&&origin.runDigest===reference.run.digest&&(origin.candidateDigest===null||origin.candidateDigest===reference.run.candidateDigest)&&(origin.reviewDigest===null||origin.reviewDigest===reference.run.reviewDigest)?Object.freeze({productionId:origin.productionId,expectedIntentDigest:origin.intentDigest}):null;
    setScreenplayOutlineNavigation(previous=>({scope,client:actual,reference,sequence:(previous?.sequence??0)+1,...(upstream?{upstream}:{})}));setCrewSub('production');setTab('crew');
  };
  const navigateScreenplayEditorialSource=(input:ScreenplayEditorialReference,kind:'quality'|'compliance')=>{const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;const reference=captureScreenplayEditorialReference(input);if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;const navigation={scope,client:actual,reference,sequence:++editorialSourceSequence.current};setEditorialSourceNavigation(kind==='quality'?{...navigation,kind:'quality'}:{...navigation,kind:'compliance'});if(kind==='quality')setQualitySourceOffer({...navigation,kind:'record'});else setComplianceSourceOffer({...navigation,kind:'record'});setEditorialSub('launch');setTab('editorial');};
  const navigateNativeComplianceSource=(input:ComplianceNativeSourceNavigation['reference'])=>{
    const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureComplianceNativeReference(input);if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    setComplianceSourceOffer({scope,client:actual,kind:'native',reference,sequence:++editorialSourceSequence.current});setEditorialSub('launch');setTab('editorial');
  };
  const navigateNativeQualitySource=(input:QualityNativeSourceNavigation['reference'])=>{
    const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureQualityNativeReference(input);if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    setQualitySourceOffer({scope,client:actual,kind:'native',reference,sequence:++editorialSourceSequence.current});setEditorialSub('launch');setTab('editorial');
  };
  const navigateOutlineQualitySource=(input:OutlineQualityReference)=>{const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;const reference=captureQualitySourceReference(input);if(reference.sourceStatus!=='observed_outline_record'||reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;const navigation={scope,client:actual,kind:'quality' as const,reference,sequence:++editorialSourceSequence.current};setEditorialSourceNavigation(navigation);setQualitySourceOffer({...navigation,kind:'record'});setEditorialSub('launch');setTab('editorial');};
  const navigateShootabilityReview=(input:ShootabilityReviewReference)=>{
    const binding=prepareBinding.current,actual=state.client;
    if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureShootabilityReviewReference(input);
    if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    setQualityReportNavigation({scope,client:actual,kind:'quality',sequence:++qualityReportSequence.current,runId:reference.runId,runDigest:reference.runDigest,shootabilityReference:reference});setEditorialSub('records');setTab('editorial');
  };
  const navigateSavedEditorialReport=(receipt:Pick<QualityLaunchReceipt,'tenantId'|'projectKey'|'actorId'|'runId'|'runDigest'>,kind:'quality'|'compliance')=>{if(!state.client||state.identity?.tenantId!==receipt.tenantId||state.identity.userId!==receipt.actorId||projectId!==receipt.projectKey||session.getState().generation!==state.generation)return;setQualityReportNavigation({scope,client:state.client,kind,sequence:++qualityReportSequence.current,runId:receipt.runId,runDigest:receipt.runDigest});setEditorialSub('records');setTab('editorial');};
  const navigateQualityCrew=(receipt:{tenantId:string;projectKey:string;subjectId:string;taskId:string})=>{if(!state.client||state.identity?.tenantId!==receipt.tenantId||state.identity.userId!==receipt.subjectId||projectId!==receipt.projectKey||session.getState().generation!==state.generation)return;setQualityCrewNavigation({scope,sequence:++qualityCrewSequence.current,taskId:receipt.taskId});setCrewSub('issues');setTab('crew');};
  const navigateReturnedScreenplay=(input:ScreenplayRecordReturnReference)=>{
    const binding=prepareBinding.current,actual=state.client;
    if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureScreenplayRecordReturnReference(input);
    if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    setScreenplayRecordNavigation(previous=>({scope,client:actual,reference,sequence:(previous?.sequence??0)+1}));setProductionRunNavigation(null);setNextEpisodeHint(null);setTab('formal-script');
  };
  const navigateReturnedOutline=(input:OutlineRecordReturnReference)=>{
    const binding=prepareBinding.current,actual=state.client;
    if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureOutlineRecordReturnReference(input);
    if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    setOutlineRecordNavigation(previous=>({scope,client:actual,reference,sequence:(previous?.sequence??0)+1}));setTab('outline');
  };
  const navigateProductionNative=(input:ScreenplayProductionNativeReference)=>{
    const binding=prepareBinding.current,actual=state.client;
    if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureProductionNativeReference(input);
    if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    setProductionNativeNavigation(previous=>({scope,client:actual,reference,sequence:(previous?.sequence??0)+1}));setNativeCandidateHint(null);setTab('versions');
  };
  const navigateLineDiscussion=(input:LineCommentNavigationReference)=>{
    const binding=prepareBinding.current,actual=state.client;
    if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const reference=captureLineCommentNavigationReference(input);
    if(reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;
    setLineCommentNavigation(previous=>({scope,client:actual,reference,sequence:(previous?.sequence??0)+1}));setTab('line-comments');
  };
  function navigateAgentComment(input:WorkbenchAgentCommentOfferValue){
    const binding=prepareBinding.current,actual=state.client;
    if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const value=captureWorkbenchAgentCommentOffer(input);
    if(value.scope.tenantId!==state.identity.tenantId||value.scope.userId!==state.identity.userId||value.scope.projectId!==projectId)return;
    setAgentCommentOffer(previous=>({scope,client:actual,value:{...value,sequence:(previous?.value.sequence??0)+1}}));setDirectorSub('storyboard');setTab('director');
  }
  function navigateCompensation(input:CompensationTarget){
    const binding=prepareBinding.current,actual=state.client;
    if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId)return;
    const value=captureCompensationTarget(input);if(value.scope.tenantId!==state.identity.tenantId||value.scope.userId!==state.identity.userId||value.scope.projectId!==projectId)return;
    setCompensationNavigation(previous=>({scope,client:actual,value:{...value,sequence:(previous?.value.sequence??0)+1}}));setDirectorSub('storyboard');setTab('director');
  }
  const read = (target: number,pin?:SourceWindow) => {
    if (!page) return;
    const nextPin=pin??currentSourcePin;
    setSourcePin(nextPin?{scope,documentId:page.documentId,kind:page.kind,value:nextPin}:null);
    setBefore(undefined); setOffset(target);
    setError(null); setMessage(null);
  };
  const previous = () => { if (page && page.excerpt.start>0) { setBefore(page.excerpt.start); setOffset(undefined); setError(null); setMessage(null); } };
  const upload = async (file: File, append: boolean, resume?:NovelImportPlan) => {
    if (!state.client || !state.identity || !projectId || !canImport || busy) return;
    const client = state.client; const generation = state.generation; const project = projectId; const job = ++operation.current;
    const active = () => session.getState().generation === generation && alive.current.projectId === project && operation.current === job;
    let apiProblem: unknown;
    setBibleSource(null);
    setSourcePreview(null);
    setBusy('正在校验来源'); setProgress(0); setError(null); setMessage(null);
    try {
      let prepared = await prepareSourceFile(file,resume?'novel':format); if (!active()) return;
      const existing = !resume && append && prepared.format === 'novel' && page?.kind === 'novel' ? page : null;
      // A stable file identity also survives a browser reload; reselecting the same file resumes existing batches.
      let documentId = existing?.documentId ?? `source-${prepared.format}-${prepared.digest}`;
      setBusy('正在导入来源');
      let result: SourceSummary;
      if (prepared.format === 'novel') {
        const owner={tenantId:state.identity.tenantId,projectKey:project,subjectId:state.identity.userId};
        let plan:NovelImportPlan;
        if(resume){const matched=matchNovelImportPlan(resume,owner,prepared);plan=matched.plan;prepared=matched.prepared;}
        else plan=createNovelImportPlan(owner,prepared,existing?{documentId:existing.documentId,revision:existing.revision}:undefined);
        documentId=plan.documentId;setNovelImportPlan(plan);
        result = await appendPreparedNovel(prepared,plan.initialRevision,async input => {
          try { return await client.append(project,documentId,input); } catch (problem) { apiProblem=problem; throw problem; }
        },value=>{if(active())setProgress(value);},active,plan.mode==='new_source');
      } else result = await client.script(project,documentId,prepared.format,prepared.title,prepared.bytes);
      if (!active()) return;
      setSourcePin(null);setSelected(result); setOffset(0); setBefore(undefined); setMessage('来源已保存。识别结果是候选，尚未采用到剧本。');
      await cache.invalidateQueries({ queryKey:['sources',generation,project] });
      await cache.invalidateQueries({ queryKey:['source',generation,project,result.kind,result.documentId] });
    } catch (problem) { if (active()) failure(apiProblem??problem); }
    finally { if (active()) { setBusy(null); setProgress(null); } }
  };
  const previewSource = async (file:File) => {
    if(!state.client||!projectId||!canImport||busy)return;
    const client=state.client,generation=state.generation,project=projectId,selectedFormat=format,selectedScope=scope,job=++operation.current;
    const active=()=>session.getState().generation===generation&&alive.current.projectId===project&&operation.current===job;
    setSourcePreview(null);setBusy('正在解析来源预览');setProgress(null);setError(null);setMessage(null);
    try {
      const prepared=await prepareSourceFile(file,selectedFormat);if(!active())return;
      const value=await client.previewSource(project,prepared);if(!active())return;
      setSourcePreview({scope:selectedScope,selection:{file,projectId:project,format:selectedFormat,value}});
    } catch(problem){if(active())failure(problem);}
    finally{if(active())setBusy(null);}
  };
  const save = async (current: SourcePage|null) => {
    if (!state.client || !current || current.kind !== 'novel') return;
    if (current.excerpt.end <= (current.checkpoint?.offset??-1)) { setMessage('这一段已标记为读过。'); return; }
    const generation=state.generation; const project=projectId; const job=++operation.current;
    const active=()=>session.getState().generation===generation && alive.current.projectId===project && operation.current===job;
    setBusy('正在保存阅读位置'); setError(null); setMessage(null);
    try {
      await state.client.checkpoint(project,current.documentId,{sourceDigest:current.sourceDigest,offset:current.excerpt.end,expectedVersion:current.checkpoint?.version??0});
      if (active()) { setMessage('阅读位置已保存，下次可以从这里继续。'); await cache.invalidateQueries({queryKey:['source',generation,project,current.kind,current.documentId]}); }
    } catch (problem) { if(active())failure(problem); }
    finally { if(active())setBusy(null); }
  };
  const connectedProject=Boolean(state.client&&state.identity&&projectId);
  const effectiveTrendsSub:TrendsSubTab=connectedProject?trendsSub:'local';
  const effectiveTrendReviewSub:TrendReviewSubTab=connectedProject?trendReviewSub:'archive';
  const anchorStudioSection:'anchors'|'director'|null=tab==='anchors'?'anchors':tab==='director'?'director':null;
  const projects=(state.identity?.grants??[]).map(grant=>({id:grant.projectId,canImport:grant.projectId===projectId && canImport}));
  const sourceCount=sources.data?sources.data.pages.reduce((total,part)=>total+part.items.length,0):null;
  const roleLabel=state.client&&permission.data?(canImport?'可编辑':'只读'):null;
  const pendingCount=[
    recoveringLineComment&&pendingLineComment,
    recoveringCrewAnswer&&pendingCrewAnswer,
    recoveringVersionSelection&&pendingVersionSelection,
    recoveringCandidateDecision&&pendingCandidateDecision,
    pendingLedger&&recoveringLedger,
    pendingLedgerReview&&recoveringLedgerReview,
    pendingLedgerNative&&recoveringLedgerNative,
    recoveringScreenplayReview&&pendingScreenplayReview,
    pendingScreenplayPrepare&&recoveringScreenplayPrepare,
    pendingFinalization&&recoveringFinalization,
    pendingGenerationDelivery&&recoveringGenerationDelivery,
    pendingLaunch&&recoveringLaunch,
    recoveringEditorialWaiver&&pendingEditorialWaiver,
    recoveringEditorialResolution&&pendingEditorialResolution,
    recoveringEditorialCompliance&&pendingEditorialCompliance,
  ].filter(Boolean).length;
  const pendingBanners=pendingCount>0?<>
    {recoveringLineComment&&pendingLineComment&&<PendingRecoveryBanner variant="inline" title="上次讨论仍有待处理的原操作" summary={`原项目 ${pendingLineComment.projectId} · 用户 ${pendingLineComment.userId??'未记录'} · 租户 ${pendingLineComment.tenantId??'未记录'}`} detail="工作区已切换或连接已失效。原命令保留在当前窗口内存中，可先导出留存；不会在新的工作区自动重发。关闭窗口会丢失此记录。" exportLabel="导出原命令" onExport={()=>exportLineCommentPending(pendingLineComment.projectId,pendingLineComment.entry)} dismissLabel="移除本地记录并继续" onDismiss={()=>setPendingLineComment(null)}/>}
    {recoveringCrewAnswer&&pendingCrewAnswer&&<section className="crew-answer-recovery crew-answer-shell" role="status"><h2>原 Question 回答仍有待确认命令</h2>{pendingCrewAnswer.fileName&&<p>已从本地文件打开：{pendingCrewAnswer.fileName}。文件内容是待处理意图，尚未证明服务端已保存。</p>}<p>原项目 {pendingCrewAnswer.entry.projectId} · 租户 {pendingCrewAnswer.entry.tenantId} · 回答人 {pendingCrewAnswer.entry.userId}</p><p>原任务 {pendingCrewAnswer.entry.command.taskId} · 问题 {pendingCrewAnswer.entry.command.questionId}</p><p>完整原命令只保存在当前窗口内存中，关闭窗口前请导出。不会在其他身份或项目重发；移除本地记录不撤销可能已保存的回答。重新连接原身份并选择原项目后，可明确恢复。</p>{crewRecoveryError&&<p role="alert">{crewRecoveryError}</p>}<details><summary>原问题与完整冻结命令</summary><p>{pendingCrewAnswer.entry.question.prompt}</p><pre>{JSON.stringify(pendingCrewAnswer.entry.command,null,2)}</pre></details><div className="crew-answer-recovery-actions"><button type="button" onClick={()=>{try{exportCrewAnswerPending(pendingCrewAnswer.entry);setCrewRecoveryError('');}catch{setCrewRecoveryError('原命令未能导出，内存记录仍保留，请明确重试。');}}}>导出原身份的完整命令</button><button type="button" disabled={!canRestoreCrewAnswer} onClick={()=>{const saved=pendingCrewAnswerRef.current,binding=crewBinding.current;if(!saved||!binding.client||saved.entry.projectId!==binding.projectId||saved.entry.tenantId!==binding.tenantId||saved.entry.userId!==binding.userId)return;saveCrewAnswerMirror({...saved,scope:binding.scope,detached:false});setCrewRecoveryError('');setCrewSub('issues');setTab('crew');}}>回到原身份与项目后恢复回答</button><button type="button" onClick={()=>{if(pendingCrewAnswerRef.current!==pendingCrewAnswer)return;saveCrewAnswerMirror(null);setCrewRecoveryError('');}}>明确移除本地记录并继续</button></div></section>}
    {recoveringVersionSelection&&pendingVersionSelection&&<PendingRecoveryBanner variant="inline" title="上次局部候选仍有待处理的原命令" summary={`原项目 ${pendingVersionSelection.projectId} · 用户 ${pendingVersionSelection.userId??'未记录'} · 租户 ${pendingVersionSelection.tenantId??'未记录'}`} detail="原命令只保留在当前窗口内存中，关闭窗口前请导出；不会自动在新身份或项目重发。" exportLabel="导出原命令" onExport={()=>exportSharedSelectionPending(pendingVersionSelection.projectId,pendingVersionSelection.entry)} dismissLabel="移除本地记录并继续" onDismiss={()=>setPendingVersionSelection(null)}/>}
    {recoveringCandidateDecision&&pendingCandidateDecision&&<PendingRecoveryBanner variant="inline" title="上次采用或拒绝仍有待处理的原操作" summary={`原项目 ${pendingCandidateDecision.projectId} · 用户 ${pendingCandidateDecision.userId??'未记录'} · 租户 ${pendingCandidateDecision.tenantId??'未记录'}`} detail="原操作只保留在当前窗口内存中，关闭窗口前请导出。不会在新的身份或项目自动重发。" exportLabel="导出原操作" onExport={()=>exportSharedDecisionPending(pendingCandidateDecision.projectId,pendingCandidateDecision.entry)} dismissLabel="移除本地记录并继续" onDismiss={()=>setPendingCandidateDecision(null)}/>}
    {pendingLedger&&recoveringLedger&&<PendingRecoveryBanner variant="shell" title="原脚本四账候选仍有待处理命令" summary={`原项目 ${pendingLedger.projectId} · 租户 ${pendingLedger.tenantId} · 用户 ${pendingLedger.userId} · 候选 ${pendingLedger.entry.candidateId}`} detail="原命令只保留在当前窗口内存中；关闭前请导出。恢复不会自动保存，也不需要重新准备来源。移除不撤销可能已保存的四账候选。" error={ledgerRecoveryError} exportLabel="导出完整原命令" onExport={()=>{try{exportScreenplayLedgerPending(pendingLedger.projectId,pendingLedger.entry);setLedgerRecoveryError('');}catch{setLedgerRecoveryError('导出未完成，原命令仍保留。');}}} restore={{label:'回原身份与项目恢复',disabled:!state.client||pendingLedger.projectId!==projectId||pendingLedger.tenantId!==state.identity?.tenantId||pendingLedger.userId!==state.identity?.userId,onRestore:()=>{const saved=ledgerMirror.current,binding=prepareBinding.current;if(!saved||!binding.client||saved.projectId!==binding.projectId||saved.tenantId!==binding.tenantId||saved.userId!==binding.userId)return;saveLedgerMirror({...saved,scope:binding.scope,detached:false});setLedgerRecoveryError('');setTab('versions');}}} dismissLabel="明确移除本地原命令" onDismiss={()=>{saveLedgerMirror(null);setLedgerRecoveryError('');}}/>}
    {pendingLedgerReview&&recoveringLedgerReview&&<PendingRecoveryBanner variant="shell" title="原四账人工审阅仍有待处理命令" summary={`原项目 ${pendingLedgerReview.projectId} · 租户 ${pendingLedgerReview.tenantId} · 审阅人 ${pendingLedgerReview.userId} · 候选 ${pendingLedgerReview.entry.source.candidateId}`} detail="完整原来源与理由顺序只保留在当前窗口内存中，请在关闭前导出。恢复不自动保存、不预检新上下文；移除不撤销可能已保存的原人审。" error={ledgerReviewRecoveryError} exportLabel="导出完整原审阅命令" onExport={()=>{try{exportScreenplayLedgerReviewPending(pendingLedgerReview.projectId,pendingLedgerReview.entry);setLedgerReviewRecoveryError('');}catch{setLedgerReviewRecoveryError('导出未完成，原命令仍保留。');}}} restore={{label:'回原身份与项目恢复',disabled:!state.client||pendingLedgerReview.projectId!==projectId||pendingLedgerReview.tenantId!==state.identity?.tenantId||pendingLedgerReview.userId!==state.identity?.userId,onRestore:()=>{const saved=ledgerReviewMirror.current,binding=prepareBinding.current;if(!saved||!binding.client||saved.projectId!==binding.projectId||saved.tenantId!==binding.tenantId||saved.userId!==binding.userId)return;saveLedgerReviewMirror({...saved,scope:binding.scope,detached:false});setLedgerReviewRecoveryError('');setTab('versions');}}} dismissLabel="明确移除本地原命令" onDismiss={()=>{saveLedgerReviewMirror(null);setLedgerReviewRecoveryError('');}}/>}
    {pendingLedgerNative&&recoveringLedgerNative&&<PendingRecoveryBanner variant="shell" title="原生四账事务仍有待处理命令" summary={`原项目 ${pendingLedgerNative.projectId} · 租户 ${pendingLedgerNative.tenantId} · 原业务拥有者 ${pendingLedgerNative.userId} · 操作 ${pendingLedgerNative.entry.kind}`} detail="完整原命令只保留在当前窗口内存中。关闭前请导出；恢复不会自动发请求或重新检查新来源。移除不撤销可能已保存的准备、采用或拒绝事务。" error={ledgerNativeRecoveryError} payload={{label:'完整原命令',value:pendingLedgerNative.entry}} exportLabel="导出完整原命令" onExport={()=>{try{exportLedgerNativePending(pendingLedgerNative.projectId,pendingLedgerNative.entry);setLedgerNativeRecoveryError('');}catch{setLedgerNativeRecoveryError('导出未完成，原命令仍保留。');}}} restore={{label:'回原身份与项目恢复',disabled:!state.client||pendingLedgerNative.projectId!==projectId||pendingLedgerNative.tenantId!==state.identity?.tenantId||pendingLedgerNative.userId!==state.identity?.userId,onRestore:()=>{const saved=ledgerNativeMirror.current,binding=prepareBinding.current;if(!saved||!binding.client||saved.projectId!==binding.projectId||saved.tenantId!==binding.tenantId||saved.userId!==binding.userId)return;saveLedgerNativeMirror({...saved,scope:binding.scope,detached:false});setLedgerNativeRecoveryError('');setTab('versions');}}} dismissLabel="明确移除本地原命令" onDismiss={()=>{saveLedgerNativeMirror(null);setLedgerNativeRecoveryError('');}}/>}
    {recoveringScreenplayReview&&pendingScreenplayReview&&<PendingRecoveryBanner variant="inline" title="上次编剧审稿仍有待处理的原命令" summary={`原项目 ${pendingScreenplayReview.projectId} · 用户 ${pendingScreenplayReview.userId??'未记录'} · 租户 ${pendingScreenplayReview.tenantId??'未记录'}`} detail="整稿和原理由只保留在当前窗口内存中，关闭前请导出。不跨身份或项目自动重发；移除本地记录不撤销可能已保存的审稿记录。" exportLabel="导出原命令" onExport={()=>exportScreenplayReviewPending(pendingScreenplayReview.projectId,pendingScreenplayReview.entry)} dismissLabel="移除本地记录并继续" onDismiss={()=>setPendingScreenplayReview(null)}/>}
    {pendingScreenplayPrepare&&recoveringScreenplayPrepare&&<PendingRecoveryBanner variant="shell" title="原人工剧本准备仍有待处理命令" summary={`项目 ${pendingScreenplayPrepare.projectId} · 租户 ${pendingScreenplayPrepare.tenantId} · 原记录人 ${pendingScreenplayPrepare.userId} · 候选 ${pendingScreenplayPrepare.entry.candidateId}`} detail="原规则与整稿保留在当前窗口内存中，关闭前请导出。不跨身份或项目重发；移除不撤销可能已保存的候选。回到原身份与项目后仍需明确恢复和确认发送。" error={prepareRecoveryError} exportLabel="导出完整原命令" onExport={()=>{try{exportScreenplayPreparePending(pendingScreenplayPrepare.projectId,pendingScreenplayPrepare.entry);setPrepareRecoveryError('');}catch{setPrepareRecoveryError('导出未完成，原命令仍保留。');}}} restore={{label:'在原身份与项目恢复原命令',disabled:!state.client||pendingScreenplayPrepare.projectId!==projectId||pendingScreenplayPrepare.tenantId!==state.identity?.tenantId||pendingScreenplayPrepare.userId!==state.identity?.userId,onRestore:()=>{const saved=prepareMirror.current,binding=prepareBinding.current;if(!saved||!binding.client||saved.projectId!==binding.projectId||saved.tenantId!==binding.tenantId||saved.userId!==binding.userId)return;savePrepareMirror({...saved,scope:binding.scope,detached:false});setPrepareRecoveryError('');setTab('formal-script');}}} dismissLabel="明确移除本地记录并继续" onDismiss={()=>{savePrepareMirror(null);setPrepareRecoveryError('');}}/>}
    {pendingFinalization&&recoveringFinalization&&<PendingRecoveryBanner variant="shell" title="原生分集候选准备仍有待处理命令" summary={`原项目 ${pendingFinalization.projectId} · 租户 ${pendingFinalization.tenantId} · 用户 ${pendingFinalization.userId} · 分集 ${pendingFinalization.entry.episodeId}`} detail={`原 applicationId ${pendingFinalization.entry.command.applicationId}。关闭窗口前请导出；不会跨身份或项目重发。恢复不会自动请求新来源或提交，移除不撤销可能已保存的原生候选。`} error={finalizationRecoveryError} exportLabel="导出完整原命令" onExport={()=>{try{exportScreenplayFinalizationPending(pendingFinalization.projectId,pendingFinalization.entry);setFinalizationRecoveryError('');}catch{setFinalizationRecoveryError('导出未完成，原命令仍保留。');}}} restore={{label:'回到原身份与项目恢复',disabled:!state.client||pendingFinalization.projectId!==projectId||pendingFinalization.tenantId!==state.identity?.tenantId||pendingFinalization.userId!==state.identity?.userId,onRestore:()=>{const saved=finalizationMirror.current,binding=prepareBinding.current;if(!saved||!binding.client||saved.projectId!==binding.projectId||saved.tenantId!==binding.tenantId||saved.userId!==binding.userId)return;saveFinalizationMirror({...saved,scope:binding.scope,detached:false});setFinalizationRecoveryError('');setTab('formal-script');}}} dismissLabel="明确移除本地原命令并继续" onDismiss={()=>{saveFinalizationMirror(null);setFinalizationRecoveryError('');}}/>}
    {pendingGenerationDelivery&&recoveringGenerationDelivery&&<PendingRecoveryBanner variant="shell" title="原生成结果仍有待确认候选交付" summary={`原项目 ${pendingGenerationDelivery.projectId} · 租户 ${pendingGenerationDelivery.tenantId} · 原作者 ${pendingGenerationDelivery.userId} · run ${pendingGenerationDelivery.entry.runId} · candidate ${pendingGenerationDelivery.entry.candidateId}`} detail="完整原命令只保留在当前窗口内存中，关闭前请导出。恢复不会自动提交或查询新来源；移除不撤销可能已保存的候选。" error={generationDeliveryRecoveryError} payload={{label:'完整冻结原命令',value:pendingGenerationDelivery.entry}} exportLabel="导出完整原命令" onExport={()=>{try{exportScreenplayGenerationDeliveryPending(pendingGenerationDelivery.projectId,pendingGenerationDelivery.entry);setGenerationDeliveryRecoveryError('');}catch{setGenerationDeliveryRecoveryError('导出未完成，原命令仍保留。');}}} restore={{label:'回原身份与项目恢复原交付',disabled:!state.client||pendingGenerationDelivery.projectId!==projectId||pendingGenerationDelivery.tenantId!==state.identity?.tenantId||pendingGenerationDelivery.userId!==state.identity?.userId,onRestore:()=>{const saved=generationDeliveryMirror.current,binding=prepareBinding.current;if(!saved||!binding.client||saved.projectId!==binding.projectId||saved.tenantId!==binding.tenantId||saved.userId!==binding.userId)return;saveGenerationDeliveryMirror({...saved,scope:binding.scope,detached:false});setGenerationDeliveryRecoveryError('');setTab('formal-script');}}} dismissLabel="明确移除本地原命令并继续" onDismiss={()=>{saveGenerationDeliveryMirror(null);setGenerationDeliveryRecoveryError('');}}/>}
    {pendingLaunch&&recoveringLaunch&&<PendingRecoveryBanner variant="shell" title="原编剧启动命令仍待确认" summary={`原项目 ${pendingLaunch.projectId} · 租户 ${pendingLaunch.tenantId} · 原作者 ${pendingLaunch.userId} · run ${pendingLaunch.entry.runId} · candidate ${pendingLaunch.entry.candidateId}`} detail="完整原命令仅保留在当前窗口内存中，关闭前请导出。恢复不会自动提交；移除本地命令不撤销可能已保存的运行或已调度任务。" error={launchRecoveryError} payload={{label:'完整冻结原命令',value:pendingLaunch.entry}} exportLabel="导出完整原命令" onExport={()=>{try{exportScreenplayLaunchPending(pendingLaunch.projectId,pendingLaunch.entry);setLaunchRecoveryError('');}catch{setLaunchRecoveryError('导出未完成，原命令仍保留。');}}} restore={{label:'回原身份与项目恢复原启动命令',disabled:!state.client||pendingLaunch.projectId!==projectId||pendingLaunch.tenantId!==state.identity?.tenantId||pendingLaunch.userId!==state.identity?.userId,onRestore:()=>{const saved=launchMirror.current,binding=prepareBinding.current;if(!saved||!binding.client||saved.projectId!==binding.projectId||saved.tenantId!==binding.tenantId||saved.userId!==binding.userId)return;saveLaunchMirror({...saved,scope:binding.scope,detached:false});setLaunchRecoveryError('');setTab('formal-script');}}} dismissLabel="明确移除本地原命令并继续" onDismiss={()=>{saveLaunchMirror(null);setLaunchRecoveryError('');}}/>}
    {recoveringEditorialWaiver&&pendingEditorialWaiver&&<PendingRecoveryBanner variant="inline" title="上次人工理由仍有待处理的原命令" summary={`原项目 ${pendingEditorialWaiver.projectId} · 用户 ${pendingEditorialWaiver.userId??'未记录'} · 租户 ${pendingEditorialWaiver.tenantId??'未记录'}`} detail="原命令只保留在当前窗口内存中，关闭窗口前请导出。不会在新的身份或项目自动重发；移除本地记录不撤销可能已保存的原理由。" exportLabel="导出原命令" onExport={()=>exportEditorialWaiverPending(pendingEditorialWaiver.projectId,pendingEditorialWaiver.entry)} dismissLabel="移除本地记录并继续" onDismiss={()=>setPendingEditorialWaiver(null)}/>}
    {recoveringEditorialResolution&&pendingEditorialResolution&&<PendingRecoveryBanner variant="inline" title="上次周期归并仍有待处理的原命令" summary={`原项目 ${pendingEditorialResolution.projectId} · 用户 ${pendingEditorialResolution.userId??'未记录'} · 租户 ${pendingEditorialResolution.tenantId??'未记录'}`} detail="工作区已切换，原命令仅保存在当前窗口内存中。关闭前可导出，不在新的身份或项目自动重发；移除本地记录不撤销可能已写入的周期结果。" exportLabel="导出原命令" onExport={()=>exportEditorialResolutionPending(pendingEditorialResolution.projectId,pendingEditorialResolution.entry)} dismissLabel="移除本地记录并继续" onDismiss={()=>setPendingEditorialResolution(null)}/>}
    {recoveringEditorialCompliance&&pendingEditorialCompliance&&<PendingRecoveryBanner variant="inline" title="上次合规人工处置仍有待处理的原命令" summary={`原项目 ${pendingEditorialCompliance.projectId} · 用户 ${pendingEditorialCompliance.userId??'未记录'} · 租户 ${pendingEditorialCompliance.tenantId??'未记录'}`} detail="原完整处置集仅保存在当前窗口内存中，关闭前请导出。不会在新的身份或项目自动重发；移除本地记录不撤销可能已保存的人审记录。" exportLabel="导出原命令" onExport={()=>exportEditorialCompliancePending(pendingEditorialCompliance.projectId,pendingEditorialCompliance.entry)} dismissLabel="移除本地记录并继续" onDismiss={()=>setPendingEditorialCompliance(null)}/>}
  </>:null;
  const recoveryContent=<>
    {pendingCount===0&&<p className="studio-recovery-empty">当前窗口暂无脱离上下文的待确认命令。若发生跨项目切换、网络中断或需要从导出文件恢复原命令，可在此处统一处理。</p>}
    {pendingBanners}
    <section className="crew-answer-recovery crew-answer-shell" aria-label="打开 Question 回答恢复文件"><details open><summary>从本地文件恢复 Question 回答</summary><p>选择本页面导出的完整待确认命令，UTF-8 JSON，最多 2 MiB。打开只在当前浏览器处理；文件声明的身份不是授权，也不证明回答已保存。</p><p>导入后先保留在待确认区，回到原身份与项目后仍需明确恢复，不会自动提交。已有原命令时不能覆盖。</p><div className="crew-answer-recovery-actions"><label>选择原命令文件 <input type="file" accept=".json,application/json" style={{maxWidth:'100%'}} disabled={crewFileLoading||pendingCrewAnswer!==null} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void openCrewAnswerFile(file);}}/></label><button type="button" disabled={!crewFileLoading} onClick={cancelCrewFile}>停止本次打开</button></div>{crewFileLoading&&<p role="status">正在读取本地恢复文件…</p>}{pendingCrewAnswer&&<p>已有待处理原命令，请先在对应区域导出并明确处理。</p>}{crewFileError&&<p role="alert">{crewFileError}</p>}</details></section>
  </>;
  const localAnchorDraftPane=hasVisited('anchors')||hasVisited('director')?<Suspense fallback={<p role="status">正在打开本地锚点草案…</p>}><AnchorWorkbench key={JSON.stringify([scope,state.identity?.tenantId,state.identity?.userId])} active={tab==='anchors'} {...(state.client&&state.identity&&projectId?{onFormalRoot:(input:import('./anchor-native-pending.js').AnchorLocalRoot)=>{const bound=prepareBinding.current;if(!state.client||!state.identity||!projectId||bound.scope!==scope||bound.client!==state.client||bound.projectId!==projectId||bound.tenantId!==state.identity.tenantId||bound.userId!==state.identity.userId)return;const value=captureAnchorRootOffer({tenantId:state.identity.tenantId,userId:state.identity.userId,projectId,source:input});setAnchorRootOffer(previous=>({scope,client:state.client!,value:{...value,sequence:(previous?.value.sequence??0)+1}}));setAnchorSub('native');}}:{})} scope={state.identity&&projectId?{tenantId:state.identity.tenantId,projectKey:projectId}:null}/></Suspense>:null;

  return <StudioShell tab={tab} connected={!!state.client} projectId={projectId} projects={projects} roleLabel={roleLabel} sourceCount={sourceCount} busy={Boolean(busy)} pendingCount={pendingCount} pendingBanners={pendingBanners} recoveryContent={recoveryContent} onSelectTab={selectTab} onSelectProject={chooseProject} onDisconnect={()=>{void disconnect();}}>
    <div className="studio-pane-host" style={{display:tab==='sources'?'block':'none'}}><ImportWorkbench key={`${state.generation}:${projectId}`} embedded connected={!!state.client} projectId={projectId}
      projects={projects}
      sources={sources.data ? {items:sources.data.pages.flatMap(part=>part.items),nextCursor:sources.data.pages.at(-1)?.nextCursor??null}:null}
      page={page} format={format} busy={busy??(reading.isFetching?'正在读取来源':sources.isFetching?'正在读取来源列表':null)} progress={progress}
      sourceDirectory={state.client&&page?<SourceDirectoryPane key={JSON.stringify(['source-directory',scope,page.kind,page.documentId,page.revision,page.sourceDigest])} client={state.client} projectId={projectId} page={page} active={tab==='sources'} blocked={!!busy||reading.isFetching} onNavigate={read} onFailure={failure}/>:null}
      sourcePreflight={state.client&&page?<SourcePreflightPane key={JSON.stringify(['source-preflight',scope,page.kind,page.documentId,page.revision,page.sourceDigest])} client={state.client} projectId={projectId} page={page} active={tab==='sources'} blocked={!!busy||reading.isFetching} onNavigate={read} onContinue={continueSource} onFailure={failure}/>:null}
      sourcePreview={sourcePreview?.scope===scope?sourcePreview.selection:null} onPreview={file=>{void previewSource(file);}}
      novelImportRecovery={state.identity?file=><NovelImportRecoveryPane owner={{tenantId:state.identity!.tenantId,projectKey:projectId,subjectId:state.identity!.userId}} plan={novelImportPlan} file={file} active={tab==='sources'} blocked={!!busy||reading.isFetching} canImport={canImport} onResume={(plan,original)=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)void upload(original,false,plan);}}/>:undefined}
      error={error} message={message} canImport={canImport} onQuickNavigate={destination=>setTab(destination)} onConnect={token=>{void connect(token);}} onDisconnect={()=>{void disconnect();}}
      onProject={chooseProject} onFormat={setFormat} onFile={(file,append)=>{void upload(file,append);}} onOpen={chooseSource} onRead={read}
      onPrevious={previous} onCheckpoint={()=>{void save(page);}} onMore={()=>{void sources.fetchNextPage();}}/></div>
    {state.client&&state.identity&&projectId&&hasVisited('project-guide')&&<div className="studio-pane-host" style={{display:tab==='project-guide'?'block':'none'}}><Suspense fallback={<p role="status">正在打开项目向导…</p>}><ProjectGuidePane client={state.client} generation={state.generation} projectId={projectId} tenantId={state.identity.tenantId} userId={state.identity.userId} active={tab==='project-guide'} onNavigate={destination=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)setTab(destination);}} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/></Suspense></div>}
    {state.client&&projectId&&hasVisited('bible')&&<div className="studio-pane-host" style={{display:tab==='bible'?'block':'none'}}><Suspense fallback={<p role="status">正在打开知识提取与审阅…</p>}><BiblePane key={`${state.generation}:${projectId}`} client={state.client} generation={state.generation} projectId={projectId}
      incomingRun={adaptationRunNavigation?.scope===scope&&adaptationRunNavigation.client===state.client&&adaptationRunNavigation.reference.kind==='bible'?adaptationRunNavigation:null} {...(state.identity?{identity:state.identity}:{})}
      permissions={permission.data?.permissions??[]} startSource={bibleSource?.scope===scope?bibleSource.source:page} active={tab==='bible'} onOutlineSource={navigateOutlineSource} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/></Suspense></div>}
    {state.client&&projectId&&hasVisited('development')&&<div className="studio-pane-host" style={{display:tab==='development'?'block':'none'}}><Suspense fallback={<p role="status">正在打开原创开发…</p>}><DevelopmentPane key={`${state.generation}:${projectId}`} client={state.client} generation={state.generation} projectId={projectId} identity={state.identity??undefined} permissions={permission.data?.permissions??[]} active={tab==='development'} onOutlineSource={navigateOutlineSource} onFailure={failure}/></Suspense></div>}
    {state.client&&state.identity&&projectId&&hasVisited('outline')&&<div className="studio-pane-host" style={{display:tab==='outline'?'block':'none'}}><Suspense fallback={<p role="status">正在打开剧作大纲…</p>}><OutlinePane key={`${state.generation}:${projectId}`} client={state.client} generation={state.generation} projectId={projectId} permissions={permission.data?.permissions??[]} incomingRecord={outlineRecordNavigation?.scope===scope&&outlineRecordNavigation.client===state.client?outlineRecordNavigation:null} incomingRun={adaptationRunNavigation?.scope===scope&&adaptationRunNavigation.client===state.client&&adaptationRunNavigation.reference.kind==='outline'&&!(outlineRecordNavigation?.scope===scope&&outlineRecordNavigation.client===state.client)?adaptationRunNavigation:null} incomingSource={outlineSourceNavigation?.scope===scope?outlineSourceNavigation.value:null} active={tab==='outline'} onProductionSource={navigateOutlineProduction} onQualitySource={navigateOutlineQualitySource} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}} identity={state.identity} /></Suspense></div>}

    {tab==='crew'&&state.client&&projectId&&<SubTabBar label="剧组与问题子视图" kicker="03 / CREW & PRODUCTION" title="剧组与问题" options={CREW_SUBTABS} value={crewSub} connected={connectedProject} onChange={setCrewSub}/>}
    {state.client&&projectId&&!recoveringCrewAnswer&&hasVisited('crew')&&<div style={{display:tab==='crew'&&crewSub==='issues'?'block':'none'}}><Suspense fallback={<p role="status">正在打开剧组工作台…</p>}><CrewPane key={`${state.generation}:${projectId}`} client={state.client} generation={state.generation} projectId={projectId} {...(state.identity?{expectedTenantId:state.identity.tenantId,expectedUserId:state.identity.userId}:{})} incomingTask={qualityCrewNavigation?.scope===scope?qualityCrewNavigation:null} initialAnswerPending={pendingCrewAnswer?.entry} onAnswerPendingChange={retainCrewAnswer} active={tab==='crew'} onFailure={failure}/></Suspense></div>}
    {state.client&&state.identity&&projectId&&hasVisited('crew')&&<div style={{display:tab==='crew'&&crewSub==='issues'?'block':'none'}}><Suspense fallback={<p role="status">正在打开本人趋势待决问题…</p>}><TrendQuestionInboxPane key={scope} client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} active={tab==='crew'} {...(trendAnswerConfirmation?.scope===scope&&trendAnswerConfirmation.client===state.client?{answerConfirmation:trendAnswerConfirmation}:{})} onAnswer={navigateTrendAnswer} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/></Suspense></div>}
    <div hidden={tab==='crew'&&crewSub!=='production'}>
      <Suspense fallback={null}>
        <AdaptationProductionStartWorkspace client={state.client} generation={state.generation} projectId={projectId} identity={state.identity} active={tab==='crew'} onOpen={()=>{setCrewSub('production');setTab('crew');}} onProgress={receipt=>{const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||receipt.tenantId!==state.identity.tenantId||receipt.projectKey!==projectId||receipt.authorId!==state.identity.userId)return;setAdaptationBatchNavigation({scope,client:actual,receipt,token:receipt.commandDigest});setCrewSub('production');setTab('crew');}} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/>
        <ScreenplayProductionStartWorkspace client={state.client} generation={state.generation} projectId={projectId} identity={state.identity} active={tab==='crew'} {...(screenplayOutlineNavigation?.scope===scope&&screenplayOutlineNavigation.client===state.client?{incomingOutline:screenplayOutlineNavigation}:{})} onOpen={()=>{setCrewSub('production');setTab('crew');}} onProgress={receipt=>{const binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||receipt.tenantId!==state.identity.tenantId||receipt.projectKey!==projectId||receipt.authorId!==state.identity.userId)return;setProductionBatchNavigation({scope,client:actual,receipt,token:receipt.commandDigest});setCrewSub('production');setTab('crew');}} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/>
      </Suspense>
    </div>
    {state.client&&state.identity&&projectId&&hasVisited('crew')&&<div style={{display:tab==='crew'&&crewSub==='production'?'block':'none'}}><Suspense fallback={<p role="status">正在打开原作到五件套制片进度…</p>}><AdaptationProductionPane client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} active={tab==='crew'} {...(adaptationBatchNavigation?.scope===scope&&adaptationBatchNavigation.client===state.client?{incomingBatch:adaptationBatchNavigation}:{})} onOpenRun={navigateAdaptationRun} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/></Suspense></div>}
    {state.client&&state.identity&&projectId&&hasVisited('crew')&&<div style={{display:tab==='crew'&&crewSub==='production'?'block':'none'}}><Suspense fallback={<p role="status">正在打开多集制片进度…</p>}><ScreenplayProductionPane client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} active={tab==='crew'} onOpenNative={navigateProductionNative} onNativeQualitySource={navigateNativeQualitySource} onNativeComplianceSource={navigateNativeComplianceSource} onQualitySource={reference=>navigateScreenplayEditorialSource(reference,'quality')} onComplianceSource={reference=>navigateScreenplayEditorialSource(reference,'compliance')} {...(productionBatchNavigation?.scope===scope&&productionBatchNavigation.client===state.client?{incomingBatch:productionBatchNavigation}:{})} onOpenGeneration={input=>{const reference=captureScreenplayProductionRunReference(input),binding=prepareBinding.current,actual=state.client;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||reference.tenantId!==state.identity.tenantId||reference.projectKey!==projectId||reference.subjectId!==state.identity.userId)return;setScreenplayRecordNavigation(null);setProductionRunNavigation(previous=>({scope,client:actual,reference,sequence:(previous?.sequence??0)+1}));setNextEpisodeHint(null);setTab('formal-script');}} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/></Suspense></div>}
    {state.client&&state.identity&&projectId&&hasVisited('crew')&&<div style={{display:tab==='crew'&&crewSub==='budget'?'block':'none'}}><Suspense fallback={<p role="status">正在打开真实预算账本…</p>}><CrewBudgetPane key={scope} client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} active={tab==='crew'} onFailure={failure}/></Suspense></div>}

    {state.client&&projectId&&hasVisited('shootability')&&<div className="studio-pane-host" style={{display:tab==='shootability'?'block':'none'}}><Suspense fallback={<p role="status">正在打开可拍性画像…</p>}><ShootabilityPane key={`${state.generation}:${projectId}`} client={state.client} generation={state.generation} projectId={projectId} {...(state.identity?{expectedTenantId:state.identity.tenantId,expectedUserId:state.identity.userId,onOpenReview:navigateShootabilityReview}:{})} active={tab==='shootability'} onFailure={failure}/></Suspense></div>}
    {state.client&&projectId&&!recoveringLineComment&&hasVisited('line-comments')&&<div className="studio-pane-host" style={{display:tab==='line-comments'?'block':'none'}}><Suspense fallback={<p role="status">正在打开台词讨论…</p>}><LineCommentsPane key={scope} client={state.client} generation={state.generation} projectId={projectId} active={tab==='line-comments'} {...(state.identity?{expectedTenantId:state.identity.tenantId,expectedUserId:state.identity.userId}:{})} {...(lineCommentNavigation?.scope===scope&&lineCommentNavigation.client===state.client?{incomingSource:lineCommentNavigation}:{})} onFailure={failure} onPendingChange={retainLineComment} onAgentComment={navigateAgentComment}/></Suspense></div>}
    {state.client&&state.identity&&projectId&&!recoveringVersionSelection&&!recoveringCandidateDecision&&!recoveringLedger&&!recoveringLedgerReview&&!recoveringLedgerNative&&hasVisited('versions')&&<div className="studio-pane-host" style={{display:tab==='versions'?'block':'none'}}><Suspense fallback={<p role="status">正在打开版本对比…</p>}><VersionComparePane key={scope} client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} active={tab==='versions'} initialLedgerPending={pendingLedger?.entry} onLedgerPendingChange={retainLedger} initialLedgerReviewPending={pendingLedgerReview?.entry} onLedgerReviewPendingChange={retainLedgerReview} initialLedgerNativePending={pendingLedgerNative?.entry} onLedgerNativePendingChange={retainLedgerNative} {...(productionNativeNavigation?.scope===scope&&productionNativeNavigation.client===state.client?{incomingProductionNative:productionNativeNavigation}:{})} {...(anchorCandidateNavigation?.scope===scope&&anchorCandidateNavigation.client===state.client?{incomingAnchorCandidate:anchorCandidateNavigation.value}:{})} externalScreenplayCandidateId={nativeCandidateHint?.scope===scope&&nativeCandidateHint.projectId===projectId?nativeCandidateHint.candidateId:undefined} onFailure={failure} onPendingChange={retainVersionSelection} onDecisionPendingChange={retainCandidateDecision} onNavigateNext={navigateNextEpisode} onQualitySource={navigateNativeQualitySource} onComplianceSource={navigateNativeComplianceSource} onTrendCandidate={navigateTrendCandidate} onDirectorReadback={navigateDirectorReadback} onCompensation={navigateCompensation}/></Suspense></div>}
    {state.client&&state.identity&&projectId&&!recoveringScreenplayReview&&!recoveringScreenplayPrepare&&!recoveringFinalization&&!recoveringGenerationDelivery&&!recoveringLaunch&&hasVisited('formal-script')&&<div className="studio-pane-host" style={{display:tab==='formal-script'?'block':'none'}}><Suspense fallback={<p role="status">正在打开正式剧本与四账…</p>}><FormalScriptPane key={scope} client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} active={tab==='formal-script'} {...(screenplayRecordNavigation?.scope===scope&&screenplayRecordNavigation.client===state.client?{incomingRecord:screenplayRecordNavigation}:{})} nextEpisodeNavigation={currentNextEpisodeNavigation} {...(productionRunNavigation?.scope===scope&&productionRunNavigation.client===state.client?{incomingGeneration:productionRunNavigation}:{})} onQualitySource={reference=>navigateScreenplayEditorialSource(reference,'quality')} onComplianceSource={reference=>navigateScreenplayEditorialSource(reference,'compliance')} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}} onOpenVersions={()=>setTab('versions')} onLineDiscussionSource={navigateLineDiscussion} onTrendLineSource={navigateTrendFormalLine} onTrendFieldSource={navigateTrendFormalSource} onOpenComments={()=>setTab('line-comments')} onScreenplayReviewPendingChange={retainScreenplayReview} initialPreparePending={pendingScreenplayPrepare?.entry} onPreparePendingChange={retainScreenplayPrepare} initialFinalizationPending={pendingFinalization?.entry} onFinalizationPendingChange={retainFinalization} initialGenerationDeliveryPending={pendingGenerationDelivery?.entry} onGenerationDeliveryPendingChange={retainGenerationDelivery} initialLaunchPending={pendingLaunch?.entry} onLaunchPendingChange={retainLaunch} onOpenNativeCandidate={id=>{setProductionNativeNavigation(null);setNativeCandidateHint({scope,projectId,candidateId:id});setTab('versions');}}/></Suspense></div>}

    {tab==='editorial'&&connectedProject&&<SubTabBar label="合规与质量审阅子视图" kicker="02 / EDITORIAL & COMPLIANCE" title="合规与质量审阅" options={EDITORIAL_SUBTABS} value={editorialSub} connected={connectedProject} onChange={setEditorialSub}/>}
    <div hidden={tab==='editorial'&&editorialSub!=='launch'}>
      <Suspense fallback={null}>
        <QualityLaunchWorkspace client={state.client} generation={state.generation} projectId={projectId} identity={state.identity} {...(qualityNativeOffer?{incomingNative:qualityNativeOffer}:{})} active={tab==='editorial'} {...(qualityRecordOffer?{incomingSource:qualityRecordOffer}:{})} onOpen={()=>{setEditorialSub('launch');setTab('editorial');}} onReport={receipt=>navigateSavedEditorialReport(receipt,'quality')} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/>
        <ComplianceLaunchWorkspace client={state.client} generation={state.generation} projectId={projectId} identity={state.identity} {...(complianceNativeOffer?{incomingNative:complianceNativeOffer}:{})} active={tab==='editorial'} {...(complianceRecordOffer?{incomingSource:complianceRecordOffer}:{})} onOpen={()=>{setEditorialSub('launch');setTab('editorial');}} onReport={receipt=>navigateSavedEditorialReport(receipt,'compliance')} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/>
      </Suspense>
    </div>
    <div hidden={tab==='editorial'&&editorialSub!=='relay'}>
      <Suspense fallback={null}>
        <QualityRelayWorkspace client={state.client} generation={state.generation} projectId={projectId} identity={state.identity} active={tab==='editorial'} onOpen={()=>{setEditorialSub('relay');setTab('editorial');}} onCrew={navigateQualityCrew} onFailure={failure}/>
        <QualityReviewTaskWorkspace client={state.client} generation={state.generation} projectId={projectId} identity={state.identity} active={tab==='editorial'} onOpen={()=>{setEditorialSub('relay');setTab('editorial');}} onCrew={navigateQualityCrew} onFailure={failure}/>
      </Suspense>
    </div>
    {state.client&&state.identity&&projectId&&!recoveringEditorialWaiver&&!recoveringEditorialResolution&&!recoveringEditorialCompliance&&hasVisited('editorial')&&<div style={{display:tab==='editorial'&&editorialSub==='records'?'block':'none'}}><Suspense fallback={<p role="status">正在打开合规与质量审阅…</p>}><EditorialReviewPane key={scope} client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} onOpenOutlineRecord={navigateReturnedOutline} onOpenScreenplayRecord={navigateReturnedScreenplay} incomingRun={qualityReportNavigation?.scope===scope&&qualityReportNavigation.client===state.client?qualityReportNavigation:null} incomingSource={editorialSourceNavigation?.scope===scope&&editorialSourceNavigation.client===state.client?editorialSourceNavigation:null} {...(qualityNativeOffer?{incomingNative:qualityNativeOffer}:{})} {...(complianceNativeOffer?{incomingNativeCompliance:complianceNativeOffer}:{})} active={tab==='editorial'} onFailure={failure} onWaiverPendingChange={retainEditorialWaiver} onResolutionPendingChange={retainEditorialResolution} onCompliancePendingChange={retainEditorialCompliance}/></Suspense></div>}

    <Suspense fallback={null}><AnchorNativeWorkspace client={state.client} identity={state.identity} generation={state.generation} projectId={projectId} active={anchorStudioSection!==null} section={anchorStudioSection} anchorSubTab={anchorSub} directorSubTab={directorSub} localDraftPane={localAnchorDraftPane} incomingCompensation={compensationNavigation?.scope===scope&&compensationNavigation.client===state.client?compensationNavigation.value:null} incomingAgentComment={agentCommentOffer?.scope===scope&&agentCommentOffer.client===state.client?agentCommentOffer.value:null} incomingDirectorReadback={directorReadbackNavigation?.scope===scope&&directorReadbackNavigation.client===state.client?directorReadbackNavigation.value:null} incomingRoot={anchorRootOffer?.scope===scope&&anchorRootOffer.client===state.client?anchorRootOffer.value:null} onSelectAnchorSubTab={setAnchorSub} onSelectDirectorSubTab={setDirectorSub} onOpenSection={openAnchorOrDirector} onOpen={()=>openAnchorOrDirector('anchors','native')} onCandidate={input=>{const bound=prepareBinding.current;if(!state.client||!state.identity||bound.scope!==scope||bound.client!==state.client||bound.projectId!==projectId||bound.tenantId!==state.identity.tenantId||bound.userId!==state.identity.userId)return;const value=captureAnchorCandidateNavigation(input);if(value.tenantId!==state.identity.tenantId||value.userId!==state.identity.userId||value.projectId!==projectId)return;setAnchorCandidateNavigation(previous=>({scope,client:state.client!,value:{...value,sequence:(previous?.value.sequence??0)+1}}));setTab('versions');}}/></Suspense>

    {tab==='trends'&&<SubTabBar label="趋势接入子视图" kicker="05 / TREND RADAR · INTAKE" title="趋势接入" options={TRENDS_SUBTABS} value={effectiveTrendsSub} connected={connectedProject} onChange={setTrendsSub}/>}
    {state.client&&state.identity&&projectId&&hasVisited('trends')&&<div style={{display:tab==='trends'&&effectiveTrendsSub==='live'?'block':'none'}}><Suspense fallback={<p role="status">正在打开采集器接收状态…</p>}><TrendHealthPane key={scope} client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} active={tab==='trends'} onFailure={failure}/></Suspense></div>}
    {state.client&&state.identity&&projectId&&hasVisited('trends')&&<div style={{display:tab==='trends'&&effectiveTrendsSub==='live'?'block':'none'}}><Suspense fallback={<p role="status">正在打开已存热点日报…</p>}><TrendDataPane key={scope} client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} active={tab==='trends'} onFailure={failure}/></Suspense></div>}
    {hasVisited('trends')&&<div style={{display:tab==='trends'&&effectiveTrendsSub==='local'?'block':'none'}}><Suspense fallback={<p role="status">正在打开本地批次准备…</p>}><TrendBatchPreparePane key={scope} active={tab==='trends'}/></Suspense></div>}
    {tab==='trends'&&effectiveTrendsSub==='local'&&<Suspense fallback={<p role="status">正在打开趋势接入…</p>}><TrendIntakePane key={scope} {...(state.identity?{expectedTenantId:state.identity.tenantId}:{})}/></Suspense>}

    {tab==='trend-reviews'&&<SubTabBar label="趋势审阅子视图" kicker="05 / TREND RADAR · REVIEW" title="趋势审阅" options={TREND_REVIEW_SUBTABS} value={effectiveTrendReviewSub} connected={connectedProject} onChange={setTrendReviewSub}/>}
    <div hidden={tab==='trend-reviews'&&effectiveTrendReviewSub!=='workflow'}>
      <Suspense fallback={null}>
        <TrendReviewStartWorkspace client={state.client} generation={state.generation} projectId={projectId} identity={state.identity} active={tab==='trend-reviews'} {...(trendAnswerConfirmation?.scope===scope&&trendAnswerConfirmation.client===state.client?{answerConfirmation:trendAnswerConfirmation}:{})} {...(trendCandidateNavigation?.scope===scope&&trendCandidateNavigation.client===state.client?{incomingCandidate:trendCandidateNavigation}:{})} {...(trendFormalSourceNavigation?.scope===scope&&trendFormalSourceNavigation.client===state.client?{incomingFormalSource:trendFormalSourceNavigation}:{})} onOpen={()=>{setTrendReviewSub('workflow');setTab('trend-reviews');}} onArchive={navigateTrendArchive} onAnswer={navigateTrendAnswer} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/>
        <TrendReviewAnswerWorkspace client={state.client} generation={state.generation} projectId={projectId} identity={state.identity} active={tab==='trend-reviews'} {...(trendAnswerNavigation?.scope===scope&&trendAnswerNavigation.client===state.client?{incoming:trendAnswerNavigation}:{})} onOpen={()=>{setTrendReviewSub('workflow');setTab('trend-reviews');}} onArchive={navigateTrendArchive} onConfirmed={receipt=>{const binding=prepareBinding.current,actual=state.client,saved=receipt.start;if(!actual||!state.identity||binding.scope!==scope||binding.client!==actual||binding.projectId!==projectId||binding.tenantId!==state.identity.tenantId||binding.userId!==state.identity.userId||saved.tenantId!==state.identity.tenantId||saved.projectKey!==projectId||saved.subjectId!==state.identity.userId)return;setTrendAnswerConfirmation(previous=>({scope,client:actual,receipt,sequence:(previous?.sequence??0)+1}));}} onFailure={problem=>{const binding=prepareBinding.current;if(binding.scope===scope&&binding.client===state.client&&binding.projectId===projectId&&binding.tenantId===state.identity?.tenantId&&binding.userId===state.identity?.userId)failure(problem);}}/>
      </Suspense>
    </div>
    {state.client&&state.identity&&projectId&&hasVisited('trend-reviews')&&<div style={{display:tab==='trend-reviews'&&effectiveTrendReviewSub==='archive'?'block':'none'}}><Suspense fallback={<p role="status">正在打开热点规则报告归档…</p>}><TrendArchivePane key={scope} client={state.client} generation={state.generation} projectId={projectId} expectedTenantId={state.identity.tenantId} expectedUserId={state.identity.userId} active={tab==='trend-reviews'} {...(trendArchiveNavigation?.scope===scope&&trendArchiveNavigation.client===state.client?{incomingReport:trendArchiveNavigation}:{})} onReading={navigateTrendReading} onFailure={failure}/></Suspense></div>}
    {hasVisited('trend-reviews')&&<div style={{display:tab==='trend-reviews'&&effectiveTrendReviewSub==='archive'?'block':'none'}}><Suspense fallback={<p role="status">正在打开趋势审阅…</p>}><TrendReviewPane key={scope} active={tab==='trend-reviews'} {...(state.identity?{expectedTenantId:state.identity.tenantId,expectedUserId:state.identity.userId}:{})} {...(projectId?{expectedProjectId:projectId}:{})} {...(trendReadingNavigation?.scope===scope&&trendReadingNavigation.client===state.client?{incoming:trendReadingNavigation}:{})} /></Suspense></div>}
  </StudioShell>;
}
