import {AccessError,authorize,parseIdentity} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ScreenplayProductionCapabilitiesSchema,ScreenplayProductionCatalogQuerySchema,ScreenplayProductionCatalogPageSchema,ScreenplayProductionRecordQuerySchema,ScreenplayProductionRecordSchema} from '@camery/ir/screenplay-production';
import {PRODUCTION_CHAIN_BYTES,ProductionChainQuerySchema,ProductionChainSchema,productionChainLinkMatches} from '@camery/ir/production-chain';
import type {ScreenplayHost} from '@camery/script/screenplay/node';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from './projects/read-cursor.js';
import type {ProjectApplicationOptions} from './projects/options.js';
import type {ScreenplayLaunchOptions} from './screenplay-launch-options.js';
import {captureScreenplayProductionIntent,screenplayProductionDigest} from './screenplay-production-contracts.js';
import {observeScreenplayProduction} from './screenplay-production.js';
import type {AdaptationProductionReadOptions} from './adaptation-production-read-options.js';
import {AdaptationProductionApplication} from './adaptation-production-application.js';

interface Context{subject:unknown;projectId:string}
type Identities=Pick<ProjectApplicationOptions['identities'],'resolveProject'>;
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'screenplay production read',32768);
/** Read-only owner discovery/proof projection. No delegation, model profile or mutation port is passed to the observer. */
export class ScreenplayProductionApplication{
  constructor(private readonly tenantId:string,private readonly options?:ScreenplayLaunchOptions,private readonly identities?:Identities,private readonly upstream?:AdaptationProductionReadOptions){if(options&&options.tenantId!==tenantId||upstream&&upstream.tenantId!==tenantId)throw new Error('Screenplay production reader tenant mismatch');}
  private context(input:Context,capabilities=false){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,'project:read');if(!capabilities&&this.options&&projectId!==this.options.projectId)throw new AccessError('FORBIDDEN');
    const scope={tenantId:this.tenantId,projectId},host:ScreenplayHost={actor:{kind:'human',id:subject.userId},scope,at:new Date().toISOString(),authorize:request=>request.action==='screenplay:read'&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};return {subject,scope,host};
  }
  capabilities(input:Context){const context=this.context(input,true),enabled=!!(this.options?.production&&this.identities&&this.options.projectId===context.scope.projectId);return capture(ScreenplayProductionCapabilitiesSchema,{contractVersion:1,projectKey:context.scope.projectId,enabled,canRead:enabled});}
  private configured(){
    if(!this.options?.production||!this.identities)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay production reader unavailable');
    // Deployment writer rotation must not hide an original owner's historical batches.
    return {options:this.options,production:this.options.production,identities:this.identities};
  }
  async catalog(input:Context&{command:unknown}){
    const context=this.context(input),{production}=this.configured(),query=capture(ScreenplayProductionCatalogQuerySchema,input.command),binding={kind:'screenplay-production-owner-catalog',...context.scope,userId:context.subject.userId,sessionId:context.subject.sessionId};
    const after=query.cursor?decodeReadCursor(binding,query.cursor,z.strictObject({after:IntakeIdSchema})).after:undefined;
    const page=await production.journal.list({...context.scope,authorId:context.subject.userId,...(after?{after}:{})});
    return captureProjectCommand(ScreenplayProductionCatalogPageSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,sourceStatus:'discovery_metadata',readOnly:true,items:page.items,nextCursor:page.next?encodeReadCursor(binding,{after:page.next}):null},'screenplay production catalog response',32768);
  }
  async record(input:Context&{command:unknown}){
    const context=this.context(input),{options,production,identities}=this.configured(),query=capture(ScreenplayProductionRecordQuerySchema,input.command),stored=await production.journal.read({...context.scope,productionId:query.productionId});
    if(!stored)throw new ProjectApplicationError('NOT_FOUND','stored screenplay production intent');const intent=captureScreenplayProductionIntent(stored);
    if(intent.tenantId!==context.scope.tenantId||intent.projectId!==context.scope.projectId||intent.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    if(intent.productionId!==query.productionId||screenplayProductionDigest(intent)!==query.expectedIntentDigest)throw new ProjectApplicationError('CONFLICT','screenplay production selected intent');
    const progress=await observeScreenplayProduction({intent,identities,generations:options.store,scripts:options.source,proofs:production.proofs,hostFor:()=>context.host});
    const body={contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,subjectId:context.subject.userId,authorId:intent.authorId,nativeProjectId:intent.target.projectId,packageId:intent.packageId,outline:intent.outline,plannedEpisodes:intent.episodes,readOnly:true,...progress,...(intent.version===3?{upstream:intent.upstream}:{})};
    return captureProjectCommand(ScreenplayProductionRecordSchema,{...body,recordDigest:projectCommandDigest(body,262144)},'screenplay production progress response',262144);
  }
  async chain(input:Context&{command:unknown}){
    const query=capture(ProductionChainQuerySchema,input.command),downstream=await this.record({...input,command:query}),link=downstream.upstream;
    // A configured read failure must remain an error, rather than appear as missing deployment wiring.
    const upstream=link&&this.upstream?.projectId===downstream.projectKey
      ?await new AdaptationProductionApplication(this.tenantId,this.upstream).record({subject:input.subject,projectId:input.projectId,command:{productionId:link.productionId,expectedIntentDigest:link.intentDigest}}):null;
    if(upstream&&!productionChainLinkMatches(downstream,upstream))throw new ProjectApplicationError('CONFLICT','production chain saved upstream relationship');
    const body={contractVersion:1,tenantId:downstream.tenantId,projectKey:downstream.projectKey,subjectId:downstream.subjectId,
      productionId:downstream.productionId,intentDigest:downstream.intentDigest,observation:'separate_reads',readOnly:true,
      state:!link?'not_linked':upstream?'linked_at_read':'upstream_not_loaded',upstream,downstream,qualityReview:'not_loaded',complianceReview:'not_loaded'};
    return captureProjectCommand(ProductionChainSchema,{...body,chainDigest:projectCommandDigest(body,PRODUCTION_CHAIN_BYTES)},'production chain response',PRODUCTION_CHAIN_BYTES);
  }
}
