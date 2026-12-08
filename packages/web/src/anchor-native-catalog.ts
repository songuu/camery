import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {StoryboardPackageV09,NativeAnchorSchema,NativeAnchorViewSchema,NativeAnchorBindingSchema} from '@camery/ir';
import {WorkbenchObjectHistorySchema,WorkbenchSnapshotSchema,WorkbenchStateSchema,type WorkbenchState,type WorkbenchObjectHistory} from '@camery/ir/workbench';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const AnchorCatalogCollectionSchema=z.enum(['anchors','anchor_views','anchor_bindings','panels','shots']);
export type AnchorCatalogCollection=z.infer<typeof AnchorCatalogCollectionSchema>;
export type NativeAnchor=z.infer<typeof NativeAnchorSchema>;
export type NativeView=z.infer<typeof NativeAnchorViewSchema>;
export type NativeBinding=z.infer<typeof NativeAnchorBindingSchema>;
export type AnchorCatalogRow=
  |{collection:'anchors';value:NativeAnchor}
  |{collection:'anchor_views';value:NativeView}
  |{collection:'anchor_bindings';value:NativeBinding}
  |{collection:'panels';value:z.infer<typeof StoryboardPackageV09>['panels'][number]}
  |{collection:'shots';value:z.infer<typeof StoryboardPackageV09>['shots'][number]};
export type AnchorCatalogPage={head:WorkbenchState;collection:AnchorCatalogCollection;total:number;nextCursor:string|null;rows:AnchorCatalogRow[];relations:z.infer<typeof WorkbenchSnapshotSchema>['relations']};
export type AnchorCatalogHistory={head:WorkbenchState;collection:AnchorCatalogCollection;objectId:string;nextCursor:string|null;items:Array<Omit<WorkbenchObjectHistory['items'][number],'value'>&{row:AnchorCatalogRow|null}>};

export function sameAnchorHead(left:WorkbenchState,right:WorkbenchState):boolean{return left.projectKey===right.projectKey&&left.projectId===right.projectId&&left.schemaVersion===right.schemaVersion&&left.snapshotRevision===right.snapshotRevision&&left.writeVersion===right.writeVersion;}
function captureHead(input:WorkbenchState):WorkbenchState{
  const head=WorkbenchStateSchema.parse(snapshotJson(input,32768,128));if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');return head;
}
function row(collection:AnchorCatalogCollection,input:unknown):AnchorCatalogRow{
  switch(collection){
    case 'anchors':return {collection,value:NativeAnchorSchema.parse(input)};
    case 'anchor_views':return {collection,value:NativeAnchorViewSchema.parse(input)};
    case 'anchor_bindings':return {collection,value:NativeAnchorBindingSchema.parse(input)};
    case 'panels':return {collection,value:StoryboardPackageV09.shape.panels.element.parse(input)};
    case 'shots':return {collection,value:StoryboardPackageV09.shape.shots.element.parse(input)};
  }
}
export function captureAnchorCatalogPage(input:unknown,expected:WorkbenchState,collection:AnchorCatalogCollection):AnchorCatalogPage{
  try{
    const head=captureHead(expected),value=WorkbenchSnapshotSchema.parse(snapshotJson(input,1_048_576,65536));
    if(value.projectKey!==head.projectKey||value.projectId!==head.projectId||value.schemaVersion!==head.schemaVersion||value.snapshotRevision!==head.snapshotRevision||value.writeVersion!==head.writeVersion||value.scope.kind!=='project'||value.scope.id!==head.projectId||value.renditionId!==null||value.rows.some(item=>item.ref.collection!==collection))throw new ApiError('CONFLICT');
    const rows=value.rows.map(item=>row(collection,item.value)),count=value.counts.find(item=>item.collection===collection)?.count??0;
    if(new Set(rows.map(item=>item.value.id)).size!==rows.length||count<rows.length||value.counts.some(item=>item.collection!==collection))throw new ApiError('BAD_RESPONSE');
    const result={head,collection,total:count,nextCursor:value.nextCursor,rows,relations:value.relations};freezeScreenplayPreparation(result);return result;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
export function captureAnchorCatalogHistory(input:unknown,expected:WorkbenchState,collection:AnchorCatalogCollection,objectId:string,beforeVersion?:number):AnchorCatalogHistory{
  try{
    const head=captureHead(expected),value=WorkbenchObjectHistorySchema.parse(snapshotJson(input,1_048_576,65536));
    if(value.projectKey!==head.projectKey||value.projectId!==head.projectId||value.snapshotRevision!==head.snapshotRevision||value.writeVersion!==head.writeVersion||value.collection!==collection||value.objectId!==objectId)throw new ApiError('CONFLICT');
    let previous=beforeVersion??Infinity;
    const items=value.items.map(item=>{
      if(item.ref.collection!==collection||item.ref.id!==objectId||item.ref.version>=previous||item.snapshotRevision>head.snapshotRevision)throw new ApiError('BAD_RESPONSE');previous=item.ref.version;
      const {value:original,...metadata}=item;return {...metadata,row:original===null?null:row(collection,original)};
    });
    const result={head,collection,objectId,nextCursor:value.nextCursor,items};freezeScreenplayPreparation(result);return result;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
