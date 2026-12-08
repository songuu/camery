import {EventEmitter} from 'node:events';
import {beforeEach,expect,it,vi} from 'vitest';
import type {PoolConfig} from 'pg';

const mocks=vi.hoisted(()=>({pools:[] as (EventEmitter&{config:PoolConfig;query:ReturnType<typeof vi.fn>;end:ReturnType<typeof vi.fn>})[],identity:vi.fn(),adopter:vi.fn(),outline:vi.fn(),screenplayIdentity:vi.fn(),screenplay:vi.fn(),catalog:vi.fn(),strictReader:vi.fn(),strictAdopter:vi.fn(),connection:vi.fn(),constructFailure:0}));
vi.mock('pg',async original=>({...await original<typeof import('pg')>(),Pool:vi.fn(function(config:PoolConfig){if(mocks.constructFailure===mocks.pools.length+1)throw new Error('private PostgreSQL authority');const pool=Object.assign(new EventEmitter(),{config,query:vi.fn(async()=>{throw new Error('Unexpected runtime SQL: no installer or model execution is allowed');}),end:vi.fn(async()=>{})});mocks.pools.push(pool);return pool;})}));
vi.mock('../src/projects/identity-role.js',()=>({verifyProjectIdentityReaderRole:mocks.identity}));
vi.mock('../src/projects/adoption-role.js',()=>({verifyProjectAdoptionRole:mocks.adopter}));
vi.mock('../src/projects/outline-adoption-role.js',()=>({verifyOutlineProjectAdoptionRole:mocks.outline}));
vi.mock('../src/projects/screenplay-adoption-role.js',()=>({verifyScreenplayProjectIdentityReaderRole:mocks.screenplayIdentity,verifyScreenplayProjectAdoptionRole:mocks.screenplay}));
vi.mock('../src/projects/shared-candidate-project-role.js',()=>({verifySharedProjectAdopterRole:mocks.strictAdopter,verifySharedProjectReaderRole:mocks.strictReader,verifySharedOutlineAdopterRole:mocks.outline}));
vi.mock('../src/projects/shared-candidate-connection-role.js',()=>({verifySharedCandidateConnection:mocks.connection}));
vi.mock('../src/projects/shared-candidate-role.js',()=>({verifySharedCandidateCatalogRole:mocks.catalog}));
import {createSharedCandidateRuntime} from '../src/projects/shared-candidate-runtime.js';
import {ProjectApplication} from '../src/projects/application.js';
import {OutlineAdoptionApplication} from '../src/projects/outline-adoption-application.js';
import {ScreenplayAdoptionApplication} from '../src/projects/screenplay-adoption-application.js';
import {SharedCandidateApplication} from '../src/projects/shared-candidate-application.js';
const config={tenantId:'tenant',readerDatabaseUrl:'postgresql://reader:private@localhost/camery',adoptionDatabaseUrl:'postgresql://adopter:private@localhost/camery',catalogDatabaseUrl:'postgresql://catalog:private@localhost/camery',outlineAdoptionDatabaseUrl:'postgresql://outline_adopter:private@localhost/camery',screenplayAdoptionDatabaseUrl:'postgresql://screenplay_adopter:private@localhost/camery'};
beforeEach(()=>{mocks.pools.length=0;mocks.constructFailure=0;for(const role of ['identity','adopter','outline','screenplayIdentity','screenplay','catalog','strictReader','strictAdopter','connection'] as const)mocks[role].mockReset().mockResolvedValue(undefined);});
it('composes the real source applications and complete native snapshot reader using independently verified role pools',async()=>{
  const runtime=await createSharedCandidateRuntime(config);expect(runtime.application).toBeInstanceOf(SharedCandidateApplication);expect(runtime.options.tenantId).toBe(config.tenantId);expect(runtime.options.workbench).toBeInstanceOf(ProjectApplication);expect(runtime.options.outline).toBeInstanceOf(OutlineAdoptionApplication);expect(runtime.options.screenplay).toBeInstanceOf(ScreenplayAdoptionApplication);
  const catalog=mocks.pools.find(pool=>pool.config.connectionString===config.catalogDatabaseUrl)!;expect(mocks.catalog).toHaveBeenCalledOnce();expect(mocks.catalog).toHaveBeenCalledWith(catalog);expect(runtime.options.catalog).toMatchObject({pool:catalog});
  const native=mocks.pools.find(pool=>pool.config.connectionString===config.adoptionDatabaseUrl)!;expect(mocks.strictAdopter).toHaveBeenCalledWith(native,{appearanceNative:false,castingSelection:false,voiceCastingSelection:false});expect(runtime.options.snapshots).toMatchObject({pool:native});expect(mocks.strictReader).toHaveBeenCalledOnce();expect(mocks.outline).toHaveBeenCalledOnce();expect(mocks.screenplay).toHaveBeenCalledOnce();
  expect(runtime.options.versions).toMatchObject({pool:expect.objectContaining({config:expect.objectContaining({connectionString:config.adoptionDatabaseUrl})})});expect(Object.isFrozen(runtime)).toBe(true);expect(Object.isFrozen(runtime.options)).toBe(true);expect(mocks.pools.every(pool=>pool.config.query_timeout===15000&&pool.config.statement_timeout===15000&&pool.config.options==='-c search_path=pg_catalog')).toBe(true);expect(mocks.pools.every(pool=>pool.query.mock.calls.length===0)).toBe(true);
  await Promise.all([runtime.close(),runtime.close()]);expect(mocks.pools.every(pool=>pool.end.mock.calls.length===1)).toBe(true);
});
it('keeps unconfigured Outline and SC capabilities absent without inventing a default source host',async()=>{const {outlineAdoptionDatabaseUrl:_outline,screenplayAdoptionDatabaseUrl:_screenplay,...base}=config;const runtime=await createSharedCandidateRuntime(base);expect(Object.hasOwn(runtime.options,'outline')).toBe(false);expect(Object.hasOwn(runtime.options,'screenplay')).toBe(false);expect(mocks.outline).not.toHaveBeenCalled();expect(mocks.screenplay).not.toHaveBeenCalled();await runtime.close();});
it.each(['outline','screenplay','catalog','strictReader','strictAdopter','connection'] as const)('closes every successfully constructed resource when %s role verification fails',async role=>{mocks[role].mockRejectedValue(new Error('private PostgreSQL credential'));await expect(createSharedCandidateRuntime(config)).rejects.toThrow('Shared candidate runtime startup failed');expect(mocks.pools.length).toBeGreaterThan(0);expect(mocks.pools.every(pool=>pool.end.mock.calls.length===1)).toBe(true);});
it.each([2,3,4,5])('closes prior sources when pool construction %i fails',async position=>{mocks.constructFailure=position;await expect(createSharedCandidateRuntime(config)).rejects.toThrow('Shared candidate runtime startup failed');expect(mocks.pools).toHaveLength(position-1);expect(mocks.pools.every(pool=>pool.end.mock.calls.length===1)).toBe(true);});
it('attempts all shutdowns exactly once even if one source pool rejects close',async()=>{const runtime=await createSharedCandidateRuntime(config);mocks.pools[2]!.end.mockRejectedValue(new Error('private shutdown credential'));await expect(runtime.close()).rejects.toThrow('Shared candidate runtime shutdown failed');await expect(runtime.close()).rejects.toThrow('Shared candidate runtime shutdown failed');expect(mocks.pools.every(pool=>pool.end.mock.calls.length===1)).toBe(true);});
it('pins own configuration data before asynchronous verification can observe a changed deployment',async()=>{const changed={...config},pending=createSharedCandidateRuntime(changed);changed.tenantId='changed';changed.catalogDatabaseUrl='private';changed.screenplayAdoptionDatabaseUrl='private';const runtime=await pending;expect(runtime.options.tenantId).toBe('tenant');expect(mocks.pools.some(pool=>pool.config.connectionString===config.catalogDatabaseUrl)).toBe(true);expect(mocks.pools.some(pool=>pool.config.connectionString===config.screenplayAdoptionDatabaseUrl)).toBe(true);await runtime.close();});
it('rejects config accessors without evaluating them or constructing pools',async()=>{const getter=vi.fn(()=>config.catalogDatabaseUrl),input=Object.defineProperty({...config},'catalogDatabaseUrl',{enumerable:true,get:getter});await expect(createSharedCandidateRuntime(input)).rejects.toThrow('Shared candidate runtime startup failed');expect(getter).not.toHaveBeenCalled();expect(mocks.pools).toHaveLength(0);});
it.each([
  {catalogDatabaseUrl:config.readerDatabaseUrl},
  {catalogDatabaseUrl:config.adoptionDatabaseUrl},
  {outlineAdoptionDatabaseUrl:config.adoptionDatabaseUrl},
  {screenplayAdoptionDatabaseUrl:config.outlineAdoptionDatabaseUrl},
  {catalogDatabaseUrl:'postgresql://catalog:private@otherhost/camery'},
  {outlineAdoptionDatabaseUrl:'postgresql://outline_adopter:private@localhost/other_database'},
  {screenplayAdoptionDatabaseUrl:'postgresql://screenplay_adopter:private@localhost:6543/camery'},
  {adoptionDatabaseUrl:'postgresql://adopter:private@localhost/camery?host=other'},
  {catalogDatabaseUrl:'postgresql://catalog:private@localhost/camery?options=-csearch_path=public'},
  {screenplayAdoptionDatabaseUrl:'postgresql://screenplay_adopter:private@localhost/camery?user=reader'},
  {readerDatabaseUrl:'postgresql://reader:private@localhost/camery?sslmode=require&sslmode=disable'},
])('refuses mixed or aliased database authority before startup: %j',async changed=>{await expect(createSharedCandidateRuntime({...config,...changed})).rejects.toThrow('Shared candidate runtime startup failed');expect(mocks.pools).toHaveLength(0);});
it('uses sanitized pool error messages for all composed capabilities',async()=>{const runtime=await createSharedCandidateRuntime(config),log=vi.spyOn(console,'error').mockImplementation(()=>{});try{for(const pool of mocks.pools)pool.emit('error',new Error('private URL credentials'));expect(log.mock.calls.length).toBe(mocks.pools.length);expect(log.mock.calls.flat().join(' ')).not.toContain('private');}finally{log.mockRestore();await runtime.close();}});
