import {OutlineError} from '@camery/script/outline/contracts';
import {OutlineSourceLocateQuerySchema,OutlineSourceLocateResultSchema,outlineSourceMatchesHint} from '@camery/script/outline/http';
import type {OutlineSourceCatalogReader} from '@camery/script/outline/node';

/** Exact discovery only; OutlineStore.start remains the authority for current source resolution. */
export async function locateOutlineSource(sources:OutlineSourceCatalogReader,scope:{tenantId:string;projectId:string},input:unknown){
  const parsed=OutlineSourceLocateQuerySchema.safeParse(input);
  if(!parsed.success)throw new OutlineError('INVALID_INPUT','outline source navigation','request');
  const hint=parsed.data,list=await sources.list({...scope,kind:hint.kind,runId:hint.runId});
  if(!list.items.length)throw new OutlineError('NOT_FOUND','outline source navigation','source');
  if(list.items.length!==1||list.nextCursor!==null)throw new OutlineError('STORAGE_FAILED','outline source navigation','catalog');
  const source=list.items[0]!.source;
  if(!outlineSourceMatchesHint(source,hint))throw new OutlineError('CONFLICT','outline source navigation','review basis');
  return OutlineSourceLocateResultSchema.parse({source,discovery:'metadata',freshness:'not_checked',readOnly:true});
}
