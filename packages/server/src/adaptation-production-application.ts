import {AccessError,authorize,parseIdentity} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ADAPTATION_PRODUCTION_READ_BYTES,AdaptationProductionCapabilitiesSchema,AdaptationProductionCatalogQuerySchema,AdaptationProductionCatalogPageSchema,AdaptationProductionRecordQuerySchema,AdaptationProductionRecordSchema} from '@camery/ir/adaptation-production';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from './projects/read-cursor.js';
import type {AdaptationProductionReadOptions} from './adaptation-production-read-options.js';
import {adaptationProductionDigest,captureAdaptationProductionIntent} from './adaptation-production-contracts.js';
import {observeAdaptationProduction} from './adaptation-production.js';

interface Context{subject:unknown;projectId:string}
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'adaptation production read',ADAPTATION_PRODUCTION_READ_BYTES);
/** The current caller reads only their original batches; deployment author rotation does not hide history. */
export class AdaptationProductionApplication{
  constructor(private readonly tenantId:string,private readonly options?:AdaptationProductionReadOptions){if(options&&options.tenantId!==tenantId)throw new Error('Adaptation production reader tenant mismatch');}
  private context(input:Context,capabilities=false){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');
    if(!capabilities&&this.options&&this.options.projectId!==projectId)throw new AccessError('FORBIDDEN');
    return {subject,scope:{tenantId:this.tenantId,projectId}};
  }
  capabilities(input:Context){const context=this.context(input,true),enabled=!!this.options&&this.options.projectId===context.scope.projectId;return capture(AdaptationProductionCapabilitiesSchema,{contractVersion:1,projectKey:context.scope.projectId,enabled,canRead:enabled});}
  private configured(){if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','adaptation production reader unavailable');return this.options;}
  async catalog(input:Context&{command:unknown}){
    const context=this.context(input),options=this.configured(),query=capture(AdaptationProductionCatalogQuerySchema,input.command),binding={kind:'adaptation-production-owner-catalog',...context.scope,userId:context.subject.userId,sessionId:context.subject.sessionId};
    const after=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({after:IntakeIdSchema})).after:undefined;
    const page=await options.journal.list({...context.scope,authorId:context.subject.userId,...(after?{after}:{})});
    return capture(AdaptationProductionCatalogPageSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,sourceStatus:'discovery_metadata',readOnly:true,items:page.items,nextCursor:page.next?encodeReadCursor(binding,{after:page.next}):null});
  }
  async record(input:Context&{command:unknown}){
    const context=this.context(input),options=this.configured(),query=capture(AdaptationProductionRecordQuerySchema,input.command),stored=await options.journal.read({...context.scope,productionId:query.productionId});
    if(!stored)throw new ProjectApplicationError('NOT_FOUND','stored adaptation production intent');
    const intent=captureAdaptationProductionIntent(stored);
    if(intent.tenantId!==context.scope.tenantId||intent.projectId!==context.scope.projectId||intent.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    if(intent.productionId!==query.productionId||adaptationProductionDigest(intent)!==query.expectedIntentDigest)throw new ProjectApplicationError('CONFLICT','adaptation production selected intent');
    const progress=await observeAdaptationProduction({intent,intents:{read:options.journal.read.bind(options.journal)},bible:options.bible,outlines:options.outlines});
    if(progress.state==='awaiting_freeze')throw new ProjectApplicationError('CONFLICT','adaptation production original intent disappeared');
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,authorId:intent.authorId,
      source:{documentId:intent.source.documentId,kind:intent.source.kind,revision:intent.source.expectedRevision,sourceDigest:intent.source.expectedSourceDigest},
      outlineBrief:{briefId:intent.outline.briefId,revision:intent.outline.expectedRevision,digest:intent.outline.expectedBriefDigest},readOnly:true,...progress};
    return capture(AdaptationProductionRecordSchema,{...body,recordDigest:projectCommandDigest(body,ADAPTATION_PRODUCTION_READ_BYTES)});
  }
}
