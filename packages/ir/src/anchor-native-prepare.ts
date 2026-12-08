import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {StoryboardPackageV08,CONTINUITY_SCHEMA_VERSION} from './schema.js';
import {validatePackage} from './validate.js';
import {ANCHOR_NATIVE_SCHEMA_VERSION,StoryboardPackageV09,ChangeSetV09,NativeAnchorSchema,NativeAnchorViewSchema,NativeAnchorBindingSchema,upgradeV08Package,type StoryboardPackageV09 as NativePackage} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {sceneViewRootIssue} from './anchor-production.js';
import {voiceViewRootIssue} from './anchor-voice.js';
import {createAnchorNativeSources} from './anchor-native-sources.js';
import type {AnchorRetainedSource,AnchorSourceHistoryRecord} from './anchor-native-retention.js';

const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export const AnchorNativeEditCommandSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('create_anchor'),value:NativeAnchorSchema.omit({version:true})}),
  z.strictObject({kind:z.literal('revise_anchor'),id:StableId,expectedVersion:Revision,value:NativeAnchorSchema.omit({id:true,version:true})}),
  z.strictObject({kind:z.literal('create_view'),value:NativeAnchorViewSchema.omit({version:true})}),
  z.strictObject({kind:z.literal('revise_view'),id:StableId,expectedVersion:Revision,value:NativeAnchorViewSchema.omit({id:true,version:true})}),
  z.strictObject({kind:z.literal('bind_materials'),expectedVersion:Revision.nullable(),value:NativeAnchorBindingSchema.omit({version:true})})
]);
export type AnchorNativeEditCommand=z.infer<typeof AnchorNativeEditCommandSchema>;
const Envelope=z.strictObject({changeId:StableId,operationId:StableId,authorId:StableId});
export class AnchorNativePreparationError extends Error{
  override readonly name='AnchorNativePreparationError';
  constructor(readonly code:'INVALID_INPUT'|'INVALID_GRAPH'|'NOT_FOUND'|'CONFLICT'|'STALE_SOURCE'|'INPUT_LIMIT',readonly context:string){super(`Native anchor preparation ${code}: ${context}`);}
}
function fail(code:AnchorNativePreparationError['code'],context:string):never{throw new AnchorNativePreparationError(code,context);}
function freeze(value:unknown):void{if(value!==null&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
function nextRevision(version:number,context:string):number{if(version>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT',context);return version+1;}
function parsed<S extends z.ZodType>(schema:S,input:unknown,context:string):z.infer<S>{const result=schema.safeParse(input);if(!result.success)fail('INVALID_INPUT',context);return result.data;}
function checked(head:NativePackage,context:string):void{
  const report=validateAnchorNativePackage(head);
  if(!report.valid)fail(report.errors.some(issue=>issue.code==='ANCHOR_INPUT_LIMIT')?'INPUT_LIMIT':'INVALID_GRAPH',context);
}

/** Pure preparation from captured trusted-host inputs. No identity/authority, persistence, adoption or media execution is performed here. */
export function prepareNativeAnchorChange(input:{head:NativePackage;command:AnchorNativeEditCommand;changeId:string;operationId:string;authorId:string;retainedSources?:readonly AnchorRetainedSource[];history?:readonly AnchorSourceHistoryRecord[]}){
  const head=parsed(StoryboardPackageV09,input.head,'native v09 base'),command=parsed(AnchorNativeEditCommandSchema,input.command,'native edit command');
  const envelope=parsed(Envelope,{changeId:input.changeId,operationId:input.operationId,authorId:input.authorId},'change identities');
  checked(head,'native v09 base');
  if(head.revision.status!=='adopted')fail('CONFLICT','base must be an adopted snapshot');
  const readSet=new Map<string,{id:string;version:number}>(),occupied=new Set<string>([head.package_id,head.project.id]);
  for(const rows of Object.values(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);
  for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);
  const record=<T extends {id:string;version:number}>(rows:readonly T[],id:string,version:number):T=>{
    const row=rows.find(value=>value.id===id);if(!row)fail('NOT_FOUND',id);
    if(row.version!==version)fail('STALE_SOURCE',`${id} v${version}`);
    readSet.set(id,{id,version});return row;
  };
  const sources=createAnchorNativeSources({head,history:input.history??[],retainedSources:input.retainedSources??[],onCurrent:ref=>readSet.set(ref.id,ref),fail});
  const freshAsset=sources.asset,freshRoot=sources.root,freshMaterial=sources.material;
  const reserve=(id:string)=>{if(occupied.has(id)||id===envelope.changeId||id===envelope.operationId)fail('CONFLICT',`object identifier ${id} is already reserved`);occupied.add(id);};
  if(envelope.changeId===envelope.operationId||occupied.has(envelope.changeId)||occupied.has(envelope.operationId))fail('CONFLICT','change identifiers collide with native identities');
  const preview=structuredClone(head);
  type Operation=z.infer<typeof ChangeSetV09>['ops'][number];let operation:Operation;
  if(command.kind==='create_anchor'){
    reserve(command.value.id);freshAsset(command.value.asset);sources.production(command.value);
    const value=NativeAnchorSchema.parse({...command.value,version:1});preview.anchors.push(value);
    operation={op:'add',op_id:envelope.operationId,collection:'anchors',value};
  }else if(command.kind==='revise_anchor'){
    const before=record(head.anchors,command.id,command.expectedVersion);
    if(before.kind!==command.value.kind)fail('CONFLICT','root category is immutable; create a distinct root instead');
    freshAsset(command.value.asset);sources.production(command.value);
    const value=NativeAnchorSchema.parse({...command.value,id:before.id,version:nextRevision(before.version,'root version limit')});
    preview.anchors=preview.anchors.map(row=>row.id===before.id?value:row);
    // The native engine owns revision bumps; operation payloads must retain the exact read version.
    const replacement={...value,version:before.version};
    if(JSON.stringify(replacement)===JSON.stringify(before))fail('CONFLICT','root content is unchanged');
    operation={op:'replace',op_id:envelope.operationId,collection:'anchors',target:before.id,value:replacement};
  }else if(command.kind==='create_view'){
    reserve(command.value.id);const root=freshRoot(command.value.root);const issue=sceneViewRootIssue(command.value,root)??voiceViewRootIssue(command.value,root);if(issue)fail('INVALID_GRAPH',issue);freshAsset(command.value.asset);
    const value=NativeAnchorViewSchema.parse({...command.value,version:1});preview.anchor_views.push(value);
    operation={op:'add',op_id:envelope.operationId,collection:'anchor_views',value};
  }else if(command.kind==='revise_view'){
    const before=record(head.anchor_views,command.id,command.expectedVersion);
    if(before.root.id!==command.value.root.id)fail('CONFLICT','derived view root identity cannot move');
    const root=freshRoot(command.value.root);const issue=sceneViewRootIssue(command.value,root)??voiceViewRootIssue(command.value,root);if(issue)fail('INVALID_GRAPH',issue);freshAsset(command.value.asset);
    const next=NativeAnchorViewSchema.parse({...command.value,id:before.id,version:nextRevision(before.version,'view version limit')});
    const replacement={...next,version:before.version};if(JSON.stringify(replacement)===JSON.stringify(before))fail('CONFLICT','view content is unchanged');
    preview.anchor_views=preview.anchor_views.map(row=>row.id===before.id?next:row);
    operation={op:'replace',op_id:envelope.operationId,collection:'anchor_views',target:before.id,value:replacement};
  }else{
    const value=command.value,existing=head.anchor_bindings.find(row=>row.target.kind===value.target.kind&&row.target.id===value.target.id);
    sources.target(value.target);
    for(const ref of value.references)freshMaterial(ref);
    if(command.expectedVersion===null){
      if(existing)fail('CONFLICT','target already has a native binding');reserve(value.id);
      const next=NativeAnchorBindingSchema.parse({...value,version:1});preview.anchor_bindings.push(next);
      operation={op:'add',op_id:envelope.operationId,collection:'anchor_bindings',value:next};
    }else{
      const before=record(head.anchor_bindings,value.id,command.expectedVersion);
      if(existing?.id!==before.id||before.target.kind!==value.target.kind||before.target.id!==value.target.id)fail('CONFLICT','binding target identity cannot move');
      const next=NativeAnchorBindingSchema.parse({...value,version:nextRevision(before.version,'binding version limit')});preview.anchor_bindings=preview.anchor_bindings.map(row=>row.id===before.id?next:row);
      const replacement={...next,version:before.version};
      if(JSON.stringify(replacement)===JSON.stringify(before))fail('CONFLICT','binding content is unchanged');
      operation={op:'replace',op_id:envelope.operationId,collection:'anchor_bindings',target:before.id,value:replacement};
    }
  }
  sources.assertUsed();
  preview.revision={number:nextRevision(head.revision.number,'snapshot revision limit'),status:'candidate',note:envelope.changeId};
  checked(preview,'proposed native anchor graph');
  const request=ChangeSetV09.parse({schema_version:ANCHOR_NATIVE_SCHEMA_VERSION,id:envelope.changeId,base_revision:head.revision.number,
    author:{kind:'user',id:envelope.authorId},status:'candidate',base_revisions:[...readSet.values()],ops:[operation]});
  const result={request,preview,meaning:'候选内容预览；未提交、未采用、未生成媒体。历史 ID 保留、锁与并发裁决仍由正式版本引擎负责。'};
  freeze(result);return result;
}

/** The exclusive upgrade creates no anchor content and cannot certify adoption or persist a new package. */
export function prepareAnchorNativeUpgrade(input:{head:unknown;changeId:string;operationId:string;authorId:string}){
  const head=parsed(StoryboardPackageV08,input.head,'native v08 upgrade base');
  const envelope=parsed(Envelope,{changeId:input.changeId,operationId:input.operationId,authorId:input.authorId},'upgrade identities');
  if(head.revision.status!=='adopted'||!validatePackage(head).valid)fail('INVALID_GRAPH','upgrade requires a valid adopted v08 base');
  if(envelope.changeId===envelope.operationId)fail('CONFLICT','upgrade identities must differ');
  const occupied=new Set([head.package_id,head.project.id]);
  for(const rows of Object.values(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);
  for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);
  if(occupied.has(envelope.changeId)||occupied.has(envelope.operationId))fail('CONFLICT','upgrade identifiers collide with native identities');
  const preview=upgradeV08Package(head);preview.revision={number:nextRevision(head.revision.number,'snapshot revision limit'),status:'candidate',note:envelope.changeId};checked(preview,'upgraded native graph');
  const request=ChangeSetV09.parse({schema_version:ANCHOR_NATIVE_SCHEMA_VERSION,id:envelope.changeId,base_revision:head.revision.number,author:{kind:'user',id:envelope.authorId},status:'candidate',base_revisions:[],
    ops:[{op:'upgrade_schema',op_id:envelope.operationId,from:CONTINUITY_SCHEMA_VERSION,to:ANCHOR_NATIVE_SCHEMA_VERSION}]});
  const result={request,preview,meaning:'独占的项目级 schema 升级候选；未提交或采用，不包含锚点内容迁移。'};freeze(result);return result;
}
