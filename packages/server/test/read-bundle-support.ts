import {vi} from 'vitest';
import {createVersionState,submitChangeSet} from '@camery/versioning';
import {upgradeV05Package} from '@camery/ir';
import type {Role,SessionIdentity} from '@camery/access';
import {changeSet,fixtureId as id,makePackage} from '../../ir/test/fixtures.js';
import {CandidateIntentSchema} from '../src/projects/intent-contracts.js';
import type {CandidateIntentBody,CandidateIntent,ProjectActionReceipt} from '../src/projects/intent-contracts.js';
import {ProjectApplication} from '../src/projects/application.js';
import type {ProjectApplicationOptions} from '../src/projects/options.js';
import {projectIntentDigest} from '../src/projects/intent-store.js';

/** The native compiler is real; the read ports are explicit doubles and supply no database evidence. */
export function projectReadBundleFixture(source:CandidateIntentBody['source']={kind:'manual'}){
  const scope=source.kind==='manual'?{tenantId:'bundle-tenant',projectId:'bundle-project'}:{tenantId:source.source.tenantId,projectId:source.source.projectId},head=upgradeV05Package(makePackage()),target=source.kind==='manual'?{tenantId:id('bundle-tenant'),projectId:head.project.id}:source.identities.target,actor={kind:'user' as const,id:id('bundle-reader')};
  const request=changeSet([{op:'update',op_id:id('bundle-change-op'),collection:'shots',target:head.shots[0]!.id,set:{action:'内部证据读取'}}],{schema_version:head.schema_version,author:actor,base_revisions:[{id:head.shots[0]!.id,version:head.shots[0]!.version}]}),pending=submitChangeSet(createVersionState(head),request);let stored={state:pending.state,writeVersion:2};
  const body={version:1 as const,scope,applicationId:'bundle-command',actor:{...actor,key:'reviewer'},target,commandDigest:'a'.repeat(64),source,expectation:{expectedSnapshotRevision:head.revision.number,expectedWriteVersion:1},changeId:request.id,request};
  let intent:CandidateIntent|null=CandidateIntentSchema.parse({...body,digest:projectIntentDigest(body),businessDigest:projectIntentDigest(body),createdAt:'2026-11-20T12:00:00.000Z'});
  const preparation:ProjectActionReceipt={version:1,changeId:request.id,status:'candidate',snapshotRevision:head.revision.number,writeVersion:2,issues:[],warnings:[],adoption:null,rejection:null};
  const subject=(role:Role='reviewer',userId='reviewer'):SessionIdentity=>({tenantId:scope.tenantId,userId,sessionId:'bundle-session',grants:[{projectId:scope.projectId,role}]});
  const identities={resolveProject:vi.fn(async()=>({...scope,versionKey:target})),resolvePrincipal:vi.fn(async(input:{tenantId:string;kind:'user';key:string})=>({...input,principal:actor})),resolve:vi.fn()};
  const versions={read:vi.fn(async()=>stored),submitWithReceipt:vi.fn(),adoptGuarded:vi.fn(),rejectWithReceipt:vi.fn()},intents={candidateForChange:vi.fn(async()=>intent),readPreparationReceipt:vi.fn(async()=>preparation),findCandidate:vi.fn(),findDecision:vi.fn(),putCandidate:vi.fn(),putDecision:vi.fn(),readDecisionReceipt:vi.fn(),preparationReceiptWriter:vi.fn(),decisionReceiptWriter:vi.fn(),listCandidateHeaders:vi.fn()};
  const development={store:{read:vi.fn(),isCurrent:vi.fn(),readForAdoption:vi.fn()},identities:{prepare:vi.fn()}},newId=vi.fn(),options={tenantId:scope.tenantId,identities,versions,intents,development,newId,reads:{head:vi.fn(),history:vi.fn()}} as unknown as ProjectApplicationOptions,application=new ProjectApplication(options),input={subject:subject(),projectId:scope.projectId,candidateId:request.id};
  return {scope,target,actor,request,preparation,subject,identities,versions,intents,development,newId,options,application,input,getIntent:()=>intent,setIntent:(next:CandidateIntent|null)=>{intent=next;},getStored:()=>stored,setStored:(next:typeof stored)=>{stored=next;}};
}
