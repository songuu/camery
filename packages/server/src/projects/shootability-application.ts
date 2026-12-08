import {authorize,parseIdentity} from '@camery/access';
import {analyzeShootability,selectShootabilityInventory,ShootabilityError} from '@camery/script/shootability';
import {SHOOTABILITY_RULE_VERSION,ShootabilityEstimateSchema,ShootabilityIssueQuerySchema,ShootabilityQuerySchema,ShootabilityIssueSourceQuerySchema,ShootabilityInventoryQuerySchema} from '@camery/ir/shootability';
import type {ShootabilityAssumptions,ShootabilityScope} from '@camery/ir/shootability';
import {z} from 'zod';
import type {ProjectApplicationOptions} from './options.js';
import {ProjectIdentityScopeSchema} from './contracts.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand} from './project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from './read-cursor.js';

interface Context{subject:unknown;projectId:string}
type Options=Pick<ProjectApplicationOptions,'tenantId'|'identities'|'versions'>;
const capture=<S extends z.ZodType>(schema:S,value:unknown)=>captureProjectCommand(schema,value,'shootability command',16384);
function splitPair(text:string,index:number){return index>0&&index<text.length&&text.charCodeAt(index-1)>=0xd800&&text.charCodeAt(index-1)<=0xdbff&&text.charCodeAt(index)>=0xdc00&&text.charCodeAt(index)<=0xdfff;}
/** Read-only planning projection. Existing project mappings and current native head are the only source of inventory. */
export class ShootabilityApplication{
  constructor(private readonly options:Options){}
  private async current(input:Context){
    const subject=parseIdentity(input.subject),projectId=capture(ProjectIdentityScopeSchema.shape.projectId,input.projectId);authorize(subject,this.options.tenantId,projectId,'project:read');
    const mapped=await this.options.identities.resolveProject({tenantId:this.options.tenantId,projectId});if(mapped.tenantId!==this.options.tenantId||mapped.projectId!==projectId)throw new ProjectApplicationError('STORAGE_FAILED','shootability project mapping');
    const stored=await this.options.versions.read(mapped.versionKey);if(!stored)throw new ProjectApplicationError('NOT_FOUND','shootability project');
    const head=stored.state.head;if(head.project.id!==mapped.versionKey.projectId)throw new ProjectApplicationError('STORAGE_FAILED','shootability native project');
    return {subject,head,source:{projectKey:projectId,projectId:head.project.id,packageId:head.package_id,schemaVersion:head.schema_version,snapshotRevision:head.revision.number,writeVersion:stored.writeVersion}};
  }
  private analysis(context:Awaited<ReturnType<ShootabilityApplication['current']>>,scope:ShootabilityScope,assumptions?:ShootabilityAssumptions){
    try{return analyzeShootability(context.head,scope,assumptions);}
    catch(error){if(error instanceof ShootabilityError)throw new ProjectApplicationError(error.code,'shootability analysis');throw error;}
  }
  private expectation(source:{snapshotRevision:number;writeVersion:number},command:{expectedSnapshotRevision:number;expectedWriteVersion:number}){
    if(source.snapshotRevision!==command.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','shootability source');if(source.writeVersion!==command.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','shootability source');
  }
  async report(input:Context&{command:unknown}){
    const command=capture(ShootabilityQuerySchema,input.command),context=await this.current(input),scope:ShootabilityScope=command.episodeId?{kind:'episode',episodeId:command.episodeId}:{kind:'project'},analysis=this.analysis(context,scope),{issues,...body}=analysis;
    return {contractVersion:1 as const,ruleVersion:SHOOTABILITY_RULE_VERSION,source:context.source,...body,issueCount:issues.length};
  }
  async estimate(input:Context&{command:unknown}){
    const command=capture(ShootabilityEstimateSchema,input.command),context=await this.current(input);this.expectation(context.source,command);
    const {issues,...body}=this.analysis(context,command.scope,command.assumptions);return {contractVersion:1 as const,ruleVersion:SHOOTABILITY_RULE_VERSION,source:context.source,...body,issueCount:issues.length};
  }
  async issues(input:Context&{command:unknown}){
    const command=capture(ShootabilityIssueQuerySchema,input.command),context=await this.current(input);this.expectation(context.source,command);
    const scope:ShootabilityScope=command.episodeId?{kind:'episode',episodeId:command.episodeId}:{kind:'project'},analysis=this.analysis(context,scope),binding={kind:'shootability-issues',source:context.source,subjectId:context.subject.userId,scope,ruleVersion:SHOOTABILITY_RULE_VERSION};
    const position=command.cursor?decodeReadCursor(binding,command.cursor,z.strictObject({id:z.string().min(1).max(200)})):null;
    const anchor=position?analysis.issues.findIndex(issue=>issue.id===position.id):-1;if(position&&anchor<0)throw new ProjectApplicationError('INVALID_INPUT','shootability issue cursor');
    const start=anchor+1,items=analysis.issues.slice(start,start+(command.limit??20)),last=items.at(-1);
    return {contractVersion:1 as const,ruleVersion:SHOOTABILITY_RULE_VERSION,source:context.source,scope,total:analysis.issues.length,items,nextCursor:start+items.length<analysis.issues.length&&last?encodeReadCursor(binding,{id:last.id}):null};
  }
  async inventory(input:Context&{command:unknown}){
    const query=capture(ShootabilityInventoryQuerySchema,input.command),context=await this.current(input);this.expectation(context.source,query);
    if(context.source.projectId!==query.nativeProjectId||context.source.packageId!==query.packageId)throw new ProjectApplicationError('CONFLICT','shootability inventory source project');
    const scope:ShootabilityScope=query.episodeId?{kind:'episode',episodeId:query.episodeId}:{kind:'project'};
    let inventory:ReturnType<typeof selectShootabilityInventory>;
    try{inventory=selectShootabilityInventory(context.head,scope);}catch(error){if(error instanceof ShootabilityError)throw new ProjectApplicationError(error.code,'shootability inventory scope');throw error;}
    const rows=[...inventory[query.kind]].sort((left,right)=>left.id<right.id?-1:left.id>right.id?1:0);
    if(rows.some((row,index)=>index>0&&rows[index-1]!.id===row.id))throw new ProjectApplicationError('STORAGE_FAILED','shootability inventory duplicate object');
    const limit=query.limit??20,binding={kind:'shootability-inventory',source:context.source,subjectId:context.subject.userId,scope,ruleVersion:SHOOTABILITY_RULE_VERSION,inventoryKind:query.kind,limit};
    const position=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({id:z.string().min(1).max(200)})):null,anchor=position?rows.findIndex(row=>row.id===position.id):-1;
    if(position&&anchor<0)throw new ProjectApplicationError('INVALID_INPUT','shootability inventory cursor');
    const start=anchor+1,selected=rows.slice(start,start+limit),collection=query.kind==='scenesWithoutLocation'?'scenes' as const:query.kind;
    const items=selected.map(row=>{const original='title' in row?row.title:'label' in row?row.label:row.name;let end=Math.min(200,original.length);if(splitPair(original,end))end--;return {collection,id:row.id,version:row.version,label:original.slice(0,end),labelLength:original.length,labelTruncated:end<original.length,episodeId:'episode_id' in row?row.episode_id:null,locationId:'location_id' in row?row.location_id:null};});
    const end=start+items.length,last=items.at(-1);
    return {contractVersion:1 as const,source:context.source,scope,ruleVersion:SHOOTABILITY_RULE_VERSION,kind:query.kind,total:rows.length,start,end,items,nextCursor:end<rows.length&&last?encodeReadCursor(binding,{id:last.id}):null,readOnly:true as const};
  }
  async issueSource(input:Context&{command:unknown}){
    const query=capture(ShootabilityIssueSourceQuerySchema,input.command),context=await this.current(input);this.expectation(context.source,query);
    if(context.source.projectId!==query.nativeProjectId||context.source.packageId!==query.packageId)throw new ProjectApplicationError('CONFLICT','shootability source project');
    const scope:ShootabilityScope=query.episodeId?{kind:'episode',episodeId:query.episodeId}:{kind:'project'},analysis=this.analysis(context,scope),matches=analysis.issues.filter(issue=>issue.id===query.issueId);
    if(matches.length!==1)throw new ProjectApplicationError(matches.length?'STORAGE_FAILED':'NOT_FOUND','shootability source issue');
    const issue=matches[0]!,scenes=context.head.scenes.filter(scene=>scene.id===issue.object.id&&scene.version===issue.object.version);
    if(scenes.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','shootability source scene');
    const scene=scenes[0]!,field=issue.path==='/title'?'title' as const:'script_text' as const,text=scene[field];
    if(text.slice(issue.start,issue.end)!==issue.quote||splitPair(text,issue.start)||splitPair(text,issue.end))throw new ProjectApplicationError('STORAGE_FAILED','shootability source quote');
    const limit=query.limit??4000,binding={kind:'shootability-issue-source',source:context.source,subjectId:context.subject.userId,scope,ruleVersion:SHOOTABILITY_RULE_VERSION,issueId:issue.id,field,mode:query.mode,limit};
    const initial=query.mode==='start'?0:Math.max(0,issue.start-Math.min(600,Math.floor((limit-issue.quote.length)/2)));
    let start=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)})).offset:initial;
    if(!query.cursor&&splitPair(text,start))start--;if(start>=text.length||splitPair(text,start))throw new ProjectApplicationError('INVALID_INPUT','shootability source position');
    let end=Math.min(start+limit,text.length);if(splitPair(text,end))end--;
    return {contractVersion:1 as const,source:context.source,scope,ruleVersion:SHOOTABILITY_RULE_VERSION,issue,episodeId:scene.episode_id,field,mode:query.mode,total:text.length,start,end,text:text.slice(start,end),nextCursor:end<text.length?encodeReadCursor(binding,{offset:end}):null,readOnly:true as const};
  }
}
