import {z} from 'zod';
import {authorize,parseIdentity} from '@camery/access';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {TrendReviewConfigurationsQuerySchema,TrendReviewConfigurationsSchema} from '@camery/ir/trend-review-sources';
import {TREND_HEALTH_SNAPSHOT_BYTES,TREND_HEALTH_PAGE_BYTES,TrendHealthSnapshotSchema,TrendHealthQuerySchema,TrendHealthPageSchema} from '@camery/ir/trend-health';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import type {TrendReaderOptions} from './reader-options.js';

interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'collector health request',32768);
const hash=(input:unknown)=>projectCommandDigest(input,TREND_HEALTH_SNAPSHOT_BYTES,'collector health snapshot');
export class TrendHealthApplication{
  constructor(private readonly tenantId:string,private readonly options?:TrendReaderOptions){if(options&&options.tenantId!==tenantId)throw new Error('Trend health tenant mismatch');}
  private scope(input:Context){const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');return {tenantId:this.tenantId,projectId,subjectId:subject.userId,sessionId:subject.sessionId};}
  capabilities(input:Context){const scope=this.scope(input);return {contractVersion:1 as const,projectKey:scope.projectId,enabled:!!this.options?.health,readOnly:true as const,scope:'tenant_shared_health' as const};}
  async configurations(input:Context&{command:unknown}){
    const scope=this.scope(input),query=capture(TrendReviewConfigurationsQuerySchema,input.command),health=this.options?.health,binding={kind:'trend-health-configurations',...scope};
    if(!health)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','collector health unavailable');
    const after=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({after:IntakeIdSchema})).after:undefined,page=await health.listConfigurations(scope.tenantId,after);
    if(page.items.some((row,index)=>row.version<=(index===0?after??'':page.items[index-1]!.version))||page.next!==null&&(page.items.length!==20||page.next!==page.items.at(-1)!.version))throw new ProjectApplicationError('STORAGE_FAILED','collector health configuration order');
    const body={contractVersion:1,tenantId:scope.tenantId,projectKey:scope.projectId,subjectId:scope.subjectId,items:page.items,nextCursor:page.next?encodeReadCursor(binding,{after:page.next}):null,readOnly:true,sourceStatus:'saved_configuration_metadata'};
    return captureProjectCommand(TrendReviewConfigurationsSchema,{...body,responseDigest:hash(body)},'health configuration catalog',65536);
  }
  async snapshot(input:Context&{command:unknown}){
    const scope=this.scope(input),query=capture(TrendHealthQuerySchema,input.command),health=this.options?.health;
    if(!health)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','collector health unavailable');
    const now=new Date().toISOString(),asOf=query.asOf??now;if(Date.parse(asOf)>Date.parse(now))throw new ProjectApplicationError('INVALID_INPUT','collector health future time');
    let snapshot:z.infer<typeof TrendHealthSnapshotSchema>;
    try{snapshot=captureProjectCommand(TrendHealthSnapshotSchema,await health.readCollectorHealth(scope.tenantId,query.configVersion,asOf),'actual collector health',TREND_HEALTH_SNAPSHOT_BYTES);}catch(error){if(error instanceof ProjectApplicationError&&error.code!=='INPUT_LIMIT')throw new ProjectApplicationError('STORAGE_FAILED','collector health stored data');throw error;}
    if(snapshot.tenantId!==scope.tenantId||snapshot.configVersion!==query.configVersion||snapshot.asOf!==asOf)throw new ProjectApplicationError('STORAGE_FAILED','collector health scope');
    if(snapshot.configHash!==query.expectedConfigHash)throw new ProjectApplicationError('CONFLICT','collector health configuration changed');
    const snapshotDigest=hash(snapshot);if(query.expectedSnapshotDigest!==undefined&&query.expectedSnapshotDigest!==snapshotDigest)throw new ProjectApplicationError('CONFLICT','collector health snapshot changed');
    const binding={kind:'trend-collector-health',...scope,configVersion:snapshot.configVersion,configHash:snapshot.configHash,asOf,snapshotDigest},offset=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({offset:z.int().min(0).max(127)})).offset:0;
    if(offset>=snapshot.collectors.length&&offset!==0)throw new ProjectApplicationError('INVALID_INPUT','collector health page offset');
    const items=snapshot.collectors.slice(offset,offset+20).map(row=>({...row,notices:snapshot.notices.filter(note=>note.collectorId===row.collectorId)}));
    const body={contractVersion:1,tenantId:scope.tenantId,projectKey:scope.projectId,subjectId:scope.subjectId,configVersion:snapshot.configVersion,configHash:snapshot.configHash,timeZone:snapshot.timeZone,scheduleEnabled:snapshot.scheduleEnabled,asOf,windowStart:snapshot.windowStart,inactiveAfterDays:snapshot.inactiveAfterDays,snapshotDigest,freshness:snapshot.freshness,summary:{registered:snapshot.collectors.length,inactive:snapshot.collectors.filter(row=>row.inactive).length,rejecting:snapshot.collectors.filter(row=>row.counts.rejected>0).length,neverPushed:snapshot.collectors.filter(row=>row.lastBatchAt===null).length,observationsConsidered:snapshot.observationCount},offset,items,nextCursor:offset+items.length<snapshot.collectors.length?encodeReadCursor(binding,{offset:offset+items.length}):null,scope:'tenant_shared_health',sourceStatus:'stored_intake_health_snapshot',observation:'snapshot_at_read',readOnly:true,schedulerStatus:'not_loaded',upstreamStatus:'not_checked'};
    return captureProjectCommand(TrendHealthPageSchema,{...body,responseDigest:hash(body)},'collector health page',TREND_HEALTH_PAGE_BYTES);
  }
}
