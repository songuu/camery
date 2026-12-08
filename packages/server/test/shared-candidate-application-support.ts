import {vi} from 'vitest';
import {SharedCandidateSummarySchema} from '@camery/ir/shared-candidates';
import {projectReadBundleFixture} from './read-bundle-support.js';
import {SharedCandidateApplication} from '../src/projects/shared-candidate-application.js';
import type {SharedCandidateOptions} from '../src/projects/shared-candidate-options.js';

/** Real native compiler and source host; only persistence and identity ports are doubles. */
export function sharedApplicationFixture(){
  const f=projectReadBundleFixture(),base=structuredClone(f.getStored().state.head),intent=f.getIntent()!;
  f.identities.resolve.mockResolvedValue({scope:f.scope,versionKey:f.target,principal:f.actor} as never);
  let header=SharedCandidateSummarySchema.parse({contractVersion:2,projectKey:f.scope.projectId,candidateId:f.request.id,applicationId:intent.applicationId,managed:true,status:'candidate',authorId:intent.actor.id,authorKey:intent.actor.key,createdAt:intent.createdAt,baseRevision:intent.expectation.expectedSnapshotRevision,operationCount:f.request.ops.length,source:{kind:'manual',sourceKey:null,runId:null,state:'unchecked'},atomicScope:{unit:'change',scope:{kind:'project',id:f.target.projectId}}});
  const catalog={find:vi.fn(async()=>header),list:vi.fn(async()=>({contractVersion:2 as const,projectKey:f.scope.projectId,projectId:f.target.projectId,snapshotRevision:f.getStored().state.head.revision.number,writeVersion:f.getStored().writeVersion,total:1,items:[header],nextCursor:null}))},snapshots={read:vi.fn(async()=>structuredClone(base))};
  const options:SharedCandidateOptions={tenantId:f.scope.tenantId,identities:f.options.identities,versions:f.options.versions,catalog,snapshots,workbench:f.application,workbenchReceipts:f.options.intents};
  const app=new SharedCandidateApplication(options),input={...f.input,sourceKind:'manual' as const},expectation={expectedSnapshotRevision:base.revision.number,expectedWriteVersion:f.getStored().writeVersion};
  return {...f,base,catalog,snapshots,options,app,input,expectation,getHeader:()=>header,setHeader:(next:typeof header)=>{header=next;},comparison:{...expectation,left:{kind:'base' as const,candidateId:f.request.id},right:{kind:'candidate' as const,candidateId:f.request.id}}};
}
