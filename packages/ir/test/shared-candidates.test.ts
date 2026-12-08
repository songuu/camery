import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import * as shared from '@camery/ir/shared-candidates';
import {CandidateReceiptSchema} from '../src/candidate-receipts';
import {WorkbenchCandidateSummarySchema,WorkbenchDifferenceSchema} from '../src/workbench';
import {fixtureId as id} from './fixtures';

const base={expectedSnapshotRevision:5,expectedWriteVersion:7};
const atomicScope={unit:'episode',scope:{kind:'episode',id:id('episode')}};
const source={kind:'screenplay',sourceKey:'screenplay-candidate',runId:null,state:'current'};
const summary={contractVersion:2,projectKey:'project',candidateId:id('candidate'),applicationId:null,managed:true,status:'candidate',authorId:id('author'),authorKey:null,createdAt:null,baseRevision:5,operationCount:18560,source,atomicScope};
const counts={operations:18560,differences:50000,issues:0,warnings:131072};
const detail={...summary,projectId:id('project'),snapshotRevision:5,writeVersion:7,baseWriteVersion:null,counts,canAdopt:true,canReject:true,blockingReasons:[],preparation:null};
const binding={contractVersion:2,projectKey:'project',projectId:id('project'),snapshotRevision:5,writeVersion:7};
const operation={operationId:id('operation'),kind:'lock',collection:'locks',target:id('line'),selectable:false};
const rawDifference={collection:'package_metadata',id:id('package'),kind:'replace',before:{shot_lineage:[]},after:{shot_lineage:[{from_ids:[id('old')],to_ids:[id('new')],revision:5}]}};
const inlineValue=(value:Record<string,unknown>)=>({encoding:'inline',value,digest:createHash('sha256').update(JSON.stringify(value)).digest('hex'),byteLength:Buffer.byteLength(JSON.stringify(value))});
const difference={...rawDifference,before:inlineValue(rawDifference.before),after:inlineValue(rawDifference.after)};
const issue={code:'SOURCE_STALE',where:'/source',message:'来源需要重新核实。'};
const page={...binding,candidateId:summary.candidateId,sourceKind:'screenplay',section:'operations',total:18560,items:[operation],nextCursor:'bound-cursor'};
const compare={...binding,left:{kind:'head'},right:{kind:'candidate',candidateId:id('candidate')},total:50000,items:[difference],nextCursor:'bound-cursor'};
const valueMetadata=(bytes:Uint8Array)=>({digest:createHash('sha256').update(bytes).digest('hex'),byteLength:bytes.byteLength});

it('publishes independent v2 contracts without expanding the Workbench v1 source vocabulary',()=>{
  expect(shared.SharedCandidateSummarySchema.parse(summary)).toEqual(summary);
  expect(WorkbenchCandidateSummarySchema.safeParse({...summary,contractVersion:1}).success).toBe(false);
  expect(shared.SHARED_CANDIDATE_PAGE_LIMIT).toBe(200);expect(shared.SHARED_CANDIDATE_ENVELOPE_BYTES).toBe(960*1024);
});
it.each(['manual','development','outline','screenplay','unmanaged'] as const)('represents exactly one real %s source without inventing legacy application information',async kind=>{
  const sourceKey=kind==='manual'||kind==='unmanaged'?null:'source',runId=kind==='development'||kind==='outline'?'source':null;
  const value={...summary,managed:kind!=='unmanaged',source:{kind,sourceKey,runId,state:'unchecked'},atomicScope:null,operationCount:null};
  expect(shared.SharedCandidateSummarySchema.parse(value)).toEqual(value);expect(value.applicationId).toBeNull();expect(value.authorKey).toBeNull();expect(value.createdAt).toBeNull();
});
it('keeps pending generated screenplay provenance separate from manual provenance',()=>{
  const value={...summary,source:{...source,state:'pending',runId:'actual-generation'}};expect(shared.SharedCandidateSummarySchema.parse(value)).toEqual(value);
  expect(shared.SharedCandidateDetailSchema.safeParse({...detail,source:value.source}).success).toBe(false);
  expect(shared.SharedCandidateDetailSchema.parse({...detail,source:value.source,canAdopt:false}).canReject).toBe(true);
  for(const kind of ['development','outline'])expect(shared.SharedCandidateSourceSchema.parse({kind,sourceKey:null,runId:null,state:'unavailable'})).toEqual({kind,sourceKey:null,runId:null,state:'unavailable'});
});
it.each([
  {source:{...source,kind:'unknown'}},{source:[source]},{source:{kind:'manual',sourceKey:'forged-source',runId:null,state:'current'}},
  {source:{kind:'unmanaged',sourceKey:null,runId:'hidden-managed-run',state:'unchecked'},managed:false},
  {source:{kind:'development',sourceKey:'run-a',runId:'run-b',state:'current'}},{source:{kind:'outline',sourceKey:'run-a',runId:null,state:'current'}},
  {source:{kind:'unmanaged',sourceKey:null,runId:null,state:'unchecked'},managed:true},{source,managed:false},
])('refuses contradictory or unrecognized ownership %j',patch=>{expect(shared.SharedCandidateSummarySchema.safeParse({...summary,...patch}).success).toBe(false);});
it('allows all declared atomic units while retaining the actual existing native adoption scope',()=>{
  const scopes=[{unit:'project',scope:{kind:'project',id:id('project')}},{unit:'episode',scope:atomicScope.scope},{unit:'ledger_snapshot',scope:atomicScope.scope},...['project','episode','scene'].map(kind=>({unit:'change',scope:{kind,id:id(kind)}}))];
  for(const scope of scopes)expect(shared.SharedCandidateAtomicScopeSchema.parse(scope)).toEqual(scope);
  for(const scope of [{kind:'shot',id:id('shot')},{kind:'episode',id:'ordinary-id'},{kind:'episode',id:id('episode')+'\n'}])expect(shared.SharedCandidateAtomicScopeSchema.safeParse({unit:'episode',scope}).success).toBe(false);
});
it('rejects atomic units that contradict their actual native permission scope',()=>{
  for(const unit of ['project','episode','ledger_snapshot'])for(const kind of ['project','episode','scene']){
    if(kind===(unit==='project'?'project':'episode'))continue;
    expect(shared.SharedCandidateAtomicScopeSchema.safeParse({unit,scope:{kind,id:id(kind)}}).success).toBe(false);
  }
});
it('rejects an episode decision body carrying a project scope before source routing',()=>{
  const scope={unit:'episode',scope:{kind:'project',id:id('project')}};
  expect(shared.SharedCandidateAdoptCommandSchema.safeParse({...base,scope}).success).toBe(false);
  expect(shared.SharedCandidateRejectCommandSchema.safeParse({...base,scope,reason:'重新核对来源。'}).success).toBe(false);
});
it('requires exact detail counts and keeps large evidence outside compact detail',()=>{
  expect(shared.SharedCandidateDetailSchema.parse(detail)).toEqual(detail);
  for(const patch of [{operations:[operation]},{differences:[difference]},{issues:[issue]},{warnings:[issue]},{counts:{...counts,operations:18561}},{counts:{...counts,warnings:131073}},{counts:{...counts,issues:131073}},{operationCount:1}])expect(shared.SharedCandidateDetailSchema.safeParse({...detail,...patch}).success).toBe(false);
  expect(shared.SharedCandidateSummarySchema.safeParse({...summary,operationCount:18561}).success).toBe(false);
  expect(shared.SharedCandidateSummarySchema.safeParse({...summary,canAdopt:true}).success).toBe(false);
});
it.each(['source-state','unknown-scope','unmanaged','adopted','prepared'] as const)('does not promise adoption or rejection under %s uncertainty',kind=>{
  const patch=kind==='source-state'?{source:{...source,state:'unavailable'}}:kind==='unknown-scope'?{atomicScope:null}:kind==='unmanaged'?{source:{kind:'unmanaged',sourceKey:null,runId:null,state:'unchecked'},managed:false}:{status:kind};
  expect(shared.SharedCandidateDetailSchema.safeParse({...detail,...patch}).success).toBe(false);
  expect(shared.SharedCandidateDetailSchema.safeParse({...detail,...patch,canAdopt:false,canReject:false}).success).toBe(true);
});
it('reuses real neutral preparation receipts and binds them to their actual application and candidate',()=>{
  const receipt=CandidateReceiptSchema.parse({contractVersion:1,projectKey:'project',candidateId:summary.candidateId,kind:'preparation',requestId:'application',status:'candidate',snapshotRevision:5,writeVersion:7,issueCount:0,warningCount:131072,adoption:null,rejection:null});
  expect(shared.SharedCandidateDetailSchema.parse({...detail,applicationId:'application',preparation:receipt}).preparation).toEqual(receipt);
  for(const patch of [{projectKey:'other-project'},{candidateId:id('other')},{requestId:'other-application'},{kind:'decision'}])expect(shared.SharedCandidateDetailSchema.safeParse({...detail,applicationId:'application',preparation:{...receipt,...patch}}).success).toBe(false);
  expect(shared.SharedCandidateDetailSchema.safeParse({...detail,preparation:receipt}).success).toBe(false);
});
it('binds catalog filters and complete filtered totals to the expected native revision and write version',()=>{
  const query={...base,sourceKind:'screenplay',runId:'actual-generation',limit:'200',cursor:'cursor'};expect(shared.SharedCandidateCatalogQuerySchema.parse(query)).toEqual({...query,limit:200});
  const catalog={...binding,total:400,items:[summary],nextCursor:'cursor'};expect(shared.SharedCandidateCatalogPageSchema.parse(catalog)).toEqual(catalog);
  expect(shared.SharedCandidateCatalogPageSchema.parse({...catalog,items:Array.from({length:200},()=>summary)}).items).toHaveLength(200);
  expect(shared.SharedCandidateCatalogPageSchema.parse({...catalog,total:0,items:[],nextCursor:null}).total).toBe(0);
  for(const patch of [{total:0},{items:Array.from({length:201},()=>summary)},{items:[]},{nextCursor:''}])expect(shared.SharedCandidateCatalogPageSchema.safeParse({...catalog,...patch}).success).toBe(false);
});
it.each([null,true,false,'','01','1.0','1e2',' 1','1\n',0,201,Infinity,1.5])('rejects ambiguous catalog/page query limit %j',limit=>{
  expect(shared.SharedCandidateCatalogQuerySchema.safeParse({...base,limit}).success).toBe(false);expect(shared.SharedCandidateEvidenceQuerySchema.safeParse({...base,section:'operations',limit}).success).toBe(false);
});
it('requires both expected native bases and strict caller-free selectors',()=>{
  for(const query of [{expectedSnapshotRevision:5},{expectedWriteVersion:7},{...base,actor:'self'},{...base,target:{projectId:id('project')}},{...base,sourceKind:'invented'},{...base,expectedWriteVersion:0}])expect(shared.SharedCandidateCatalogQuerySchema.safeParse(query).success).toBe(false);
  expect(shared.SharedCandidateSelectorSchema.parse({candidateId:summary.candidateId,sourceKind:'screenplay'})).toEqual({candidateId:summary.candidateId,sourceKind:'screenplay'});
  expect(shared.SharedCandidateSelectorSchema.safeParse({candidateId:summary.candidateId,sourceKind:'manual',actor:'self'}).success).toBe(false);
});
it('pages all four evidence sections with complete native totals and the actual row schema',()=>{
  for(const section of ['operations','differences','issues','warnings']){
    const items=section==='operations'?[operation]:section==='differences'?[difference]:[issue],total=section==='operations'?18560:section==='differences'?50000:131072;
    expect(shared.SharedCandidateEvidenceQuerySchema.parse({...base,section,limit:'200'})).toEqual({...base,section,limit:200});
    expect(shared.SharedCandidateEvidencePageSchema.parse({...page,section,total,items}).items).toEqual(items);
  }
  expect(shared.SharedCandidateEvidencePageSchema.safeParse({...page,section:'warnings',items:[operation]}).success).toBe(false);
  expect(shared.SharedCandidateEvidencePageSchema.safeParse({...page,items:Array.from({length:201},()=>operation)}).success).toBe(false);
  expect(shared.SharedCandidateEvidencePageSchema.parse({...page,items:Array.from({length:200},()=>operation)}).items).toHaveLength(200);
  expect(shared.SharedCandidateEvidencePageSchema.safeParse({...page,total:18561}).success).toBe(false);
  expect(shared.SharedCandidateEvidencePageSchema.safeParse({...page,section:'warnings',total:131073,items:[issue]}).success).toBe(false);
});
it('reuses arbitrary Workbench difference collections including package metadata and keeps comparisons paged',()=>{
  expect(WorkbenchDifferenceSchema.parse(rawDifference)).toEqual(rawDifference);expect(shared.SharedCandidateComparePageSchema.parse(compare)).toEqual(compare);
  const query={...base,left:compare.left,right:compare.right,limit:'200',cursor:'cursor'};expect(shared.SharedCandidateCompareQuerySchema.parse(query)).toEqual({...query,limit:200});
  for(const left of [{kind:'revision',revision:5},{kind:'candidate'},{kind:'head',sourceKind:'manual'}])expect(shared.SharedCandidateCompareQuerySchema.safeParse({...query,left}).success).toBe(false);
  expect(shared.SharedCandidateComparePageSchema.safeParse({...compare,items:Array.from({length:201},()=>difference)}).success).toBe(false);
  expect(shared.SharedCandidateComparePageSchema.parse({...compare,items:Array.from({length:200},()=>difference)}).items).toHaveLength(200);
});
it('uses separate source routing selectors and strict explicit decision bodies with expected scope and dual CAS',()=>{
  const adopt={...base,scope:atomicScope};expect(shared.SharedCandidateAdoptCommandSchema.parse(adopt)).toEqual(adopt);
  expect(shared.SharedCandidateRejectCommandSchema.parse({...adopt,reason:'重新核对当前来源。'}).reason).toBe('重新核对当前来源。');
  for(const extra of [{sourceKind:'manual'},{source},{sourceProof:{digest:'a'.repeat(64)}},{actor:{id:id('forged')}},{target:{projectId:id('project')}},{candidateId:id('candidate')},{scope:atomicScope.scope}])expect(shared.SharedCandidateAdoptCommandSchema.safeParse({...adopt,...extra}).success).toBe(false);
  for(const reason of ['','  ','\0','\ud800','a'.repeat(501)])expect(shared.SharedCandidateRejectCommandSchema.safeParse({...adopt,reason}).success).toBe(false);
});
it('represents a scene value larger than the envelope as a complete deferred reference without inventing inline content',()=>{
  const value={id:id('scene'),script_text:'未截断正文。'.repeat(100000)},bytes=Buffer.from(JSON.stringify(value)),metadata=valueMetadata(bytes),reference={encoding:'base64url-json-utf8',...metadata};
  expect(bytes.byteLength).toBeGreaterThan(shared.SHARED_CANDIDATE_ENVELOPE_BYTES);expect(shared.SharedCandidateValueReferenceSchema.parse(reference)).toEqual(reference);
  const inline={encoding:'inline',value:{script_text:'原文。'},...valueMetadata(Buffer.from(JSON.stringify({script_text:'原文。'})))};
  expect(shared.SharedCandidateValueReferenceSchema.parse(inline)).toEqual(inline);
  for(const invalid of [{encoding:'inline',...metadata},{...reference,value},{...inline,byteLength:0},{...reference,digest:'forged'}])expect(shared.SharedCandidateValueReferenceSchema.safeParse(invalid).success).toBe(false);
  const row={collection:'scenes',id:value.id,kind:'add',before:null,after:reference};expect(shared.SharedCandidateDifferenceSchema.parse(row)).toEqual(row);
  expect(shared.SharedCandidateComparePageSchema.parse({...compare,items:[row]}).items).toEqual([row]);expect(shared.SharedCandidateEvidencePageSchema.parse({...page,section:'differences',total:50000,items:[row]}).items).toEqual([row]);
  for(const invalid of [{...row,before:inline},{...row,after:null},{...row,kind:'remove'},{...row,kind:'replace'}])expect(shared.SharedCandidateDifferenceSchema.safeParse(invalid).success).toBe(false);
  expect(shared.SharedCandidateDifferenceSchema.parse({...row,kind:'remove',before:reference,after:null}).before).toEqual(reference);expect(shared.SharedCandidateDifferenceSchema.parse({...row,kind:'replace',before:inline}).after).toEqual(reference);
});
it('reassembles complete JSON UTF-8 byte pages with bound selectors, exact offsets and honest continuation',()=>{
  const bytes=Buffer.from(JSON.stringify({script_text:'完整分块内容。'.repeat(100000)})),metadata=valueMetadata(bytes),selectors={left:{kind:'base',candidateId:summary.candidateId},right:{kind:'candidate',candidateId:summary.candidateId}},address={...selectors,side:'after',collection:'scenes',id:id('scene')};
  const query={...base,...address,expectedDigest:metadata.digest,limit:'262144',cursor:'bound-cursor'};expect(shared.SharedCandidateValueQuerySchema.parse(query)).toEqual({...query,limit:262144});
  const chunks:Buffer[]=[];let first:Record<string,unknown>|undefined;
  for(let offset=0;offset<bytes.byteLength;offset+=65536){const chunk=bytes.subarray(offset,offset+65536),value={...binding,...address,encoding:'base64url-json-utf8',digest:metadata.digest,total:bytes.byteLength,offset,data:chunk.toString('base64url'),nextCursor:offset+chunk.byteLength<bytes.byteLength?'next-bound-cursor':null};
    first??=value;const parsed=shared.SharedCandidateValuePageSchema.parse(value);chunks.push(Buffer.from(parsed.data,'base64url'));}
  const complete=Buffer.concat(chunks);expect(complete).toEqual(bytes);expect(valueMetadata(complete)).toEqual(metadata);
  for(const patch of [{offset:-1},{offset:bytes.byteLength},{total:1},{data:'A'},{data:'AA=='},{data:'AA\n'},{data:Buffer.alloc(262145).toString('base64url')},{nextCursor:null},{nextCursor:''},{nextCursor:'c'.repeat(4097)},{scope:{kind:'project',id:id('other-project')}},{projectId:'ordinary-project'},{left:{kind:'base'}}])expect(shared.SharedCandidateValuePageSchema.safeParse({...first,...patch}).success).toBe(false);
  for(const limit of [0,262145,null,true,'01','1.0','1e3','1\n'])expect(shared.SharedCandidateValueQuerySchema.safeParse({...query,limit}).success).toBe(false);
  const final={...first,total:1,offset:0,data:'AA',nextCursor:null};expect(shared.SharedCandidateValuePageSchema.parse(final).nextCursor).toBeNull();expect(shared.SharedCandidateValuePageSchema.safeParse({...final,nextCursor:'unexpected'}).success).toBe(false);
  expect(shared.SharedCandidateDetailSchema.parse({...detail,counts:{...counts,differences:null},blockingReasons:['SCHEMA_MISMATCH']}).counts.differences).toBeNull();
  expect(shared.SharedCandidateDetailSchema.safeParse({...detail,counts:{...counts,differences:null}}).success).toBe(false);
});
