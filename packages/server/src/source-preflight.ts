import {ImportError,createSourcePreflight,createSourcePreflightIssues,searchSourceText} from '@camery/ingest';
import {SourcePreflightQuerySchema,SourcePreflightIssueQuerySchema,SourceSearchQuerySchema} from '@camery/ingest/contracts';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import type {SourceStores} from './ingest.js';
type SourceScope={tenantId:string;projectId:string;documentId:string;readerId:string};
async function storedSource(stores:SourceStores,scope:SourceScope,kind:'novel'|'script'){
  if(kind==='novel'){
    const result=await stores.novels.read(scope);
    return {documentId:scope.documentId,title:result.snapshot.title??scope.documentId,kind:'novel' as const,revision:result.snapshot.revision,document:result.document};
  }
  const result=await stores.scripts.read({tenantId:scope.tenantId,projectId:scope.projectId,documentId:scope.documentId});
  return {documentId:result.summary.documentId,title:result.summary.title,kind:result.summary.kind,revision:result.summary.revision,document:result.document};
}

/** Reads the actual stored document; no client-provided text or checkpoint update is accepted. */
export async function readSourcePreflight(stores:SourceStores,scope:SourceScope,body:unknown,capabilities:{bibleAvailable:boolean;canRunTasks:boolean}) {
  const parsed=SourcePreflightQuerySchema.safeParse(body);
  if(!parsed.success)throw new ImportError('INVALID_INPUT','source preflight request');
  const command=parsed.data;
  return createSourcePreflight(await storedSource(stores,scope,command.kind),command,capabilities);
}
export async function readSourcePreflightIssues(stores:SourceStores,scope:SourceScope,body:unknown){
  const parsed=SourcePreflightIssueQuerySchema.safeParse(body);if(!parsed.success)throw new ImportError('INVALID_INPUT','source preflight issue request');
  return createSourcePreflightIssues(await storedSource(stores,scope,parsed.data.kind),parsed.data);
}
export async function readSourceSearch(stores:SourceStores,scope:SourceScope,body:unknown){
  let captured:unknown;try{captured=snapshotJson(body,32768);}catch(problem){throw new ImportError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT','source search request');}
  const parsed=SourceSearchQuerySchema.safeParse(captured);if(!parsed.success)throw new ImportError('INVALID_INPUT','source search request');
  return searchSourceText(await storedSource(stores,scope,parsed.data.kind),parsed.data);
}
