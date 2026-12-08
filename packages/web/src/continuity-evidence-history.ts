import {DialogueLine,StoryboardPackageV08,LedgerEvidenceSchema,type LedgerEvidence} from '@camery/ir';
import {WorkbenchObjectHistorySchema} from '@camery/ir/workbench';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError,type ApiClient} from './api.js';

export interface ContinuityEvidenceHistory{
  evidence:LedgerEvidence;record:Record<string,unknown>;recordedSnapshotRevision:number;snapshotRevision:number;writeVersion:number;
  field:'summary'|'text';text:string;selection:{start:number;end:number}|null;parent:{collection:'scenes'|'beats';id:string};
  line:{speakerId:string;kind:'on_screen'|'inner_monologue'|'off_screen'|'narration';delivery:string;locked:boolean}|null;
}
/** Follow the original versioned evidence only; neither current text nor ancestor history replaces it. */
export async function readContinuityEvidenceHistory(client:Pick<ApiClient,'readWorkbenchObjectHistory'>,projectKey:string,nativeProjectId:string,ledgerSnapshotRevision:number,input:LedgerEvidence,signal:AbortSignal,isCurrent:()=>boolean):Promise<ContinuityEvidenceHistory>{
  const active=()=>{if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');};active();let evidence:LedgerEvidence;
  try{evidence=LedgerEvidenceSchema.parse(snapshotJson(input,32768));}catch{throw new ApiError('INVALID_REQUEST');}
  const ref=evidence.evidence.event,collection=ref.kind==='beat'?'beats' as const:'lines' as const;
  const raw=await client.readWorkbenchObjectHistory(projectKey,collection,ref.id,{version:ref.version,limit:1},signal);active();
  let page;try{page=WorkbenchObjectHistorySchema.parse(snapshotJson(raw,983040,65536));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
  const row=page.items[0];if(page.projectKey!==projectKey||page.projectId!==nativeProjectId||page.collection!==collection||page.objectId!==ref.id||page.snapshotRevision<ledgerSnapshotRevision||page.nextCursor!==null||page.items.length!==1||!row||row.ref.collection!==collection||row.ref.id!==ref.id||row.ref.version!==ref.version||row.snapshotRevision>ledgerSnapshotRevision)throw new ApiError('BAD_RESPONSE');
  if(row.deleted||row.value===null)throw new ApiError('NOT_FOUND');
  let text:string,field:'summary'|'text',parent:ContinuityEvidenceHistory['parent'],line:ContinuityEvidenceHistory['line']=null;
  if(ref.kind==='line'){
    const parsed=DialogueLine.safeParse(row.value);if(!parsed.success)throw new ApiError('BAD_RESPONSE');const value=parsed.data;text=value.text;field='text';parent={collection:'beats',id:value.beat_id};line={speakerId:value.speaker_id,kind:value.kind,delivery:value.delivery,locked:value.locked};
  }else{
    const parsed=StoryboardPackageV08.shape.beats.element.safeParse(row.value);if(!parsed.success)throw new ApiError('BAD_RESPONSE');text=parsed.data.summary;field='summary';parent={collection:'scenes',id:parsed.data.scene_id};
  }
  if(!text.isWellFormed())throw new ApiError('BAD_RESPONSE');const quote=evidence.evidence.quote,start=text.indexOf(quote);if(start<0)throw new ApiError('BAD_RESPONSE');
  const selection=text.indexOf(quote,start+1)<0?{start,end:start+quote.length}:null;active();
  return {evidence,record:row.value,recordedSnapshotRevision:row.snapshotRevision,snapshotRevision:page.snapshotRevision,writeVersion:page.writeVersion,field,text,selection,parent,line};
}
