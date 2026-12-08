import { z } from 'zod';
import { boundedOutlineSchema } from '@camery/script/outline/http';
import type { OutlineFormalRef, OutlineFormalListQuery } from '@camery/ir/outline-formal';
import { snapshotJson } from '@camery/methods/json';

export const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Me = z.strictObject({ tenantId: Id, userId: Id, grants: z.array(z.strictObject({ projectId: Id, role: z.string().min(1).max(32) })).max(10000) });
export type Identity = z.infer<typeof Me>;
const Access = z.strictObject({ projectId: Id, permissions: z.array(z.string().min(1).max(64)).max(32) });
export const Progress = z.strictObject({ offset: z.number().int().nonnegative(), version: z.number().int().positive() });
export class ApiError extends Error { constructor(readonly code: string) { super(`Request failed (${code})`); this.name = 'ApiError'; } }
export function id(value: string): string { if (!Id.safeParse(value).success) throw new ApiError('INVALID_REQUEST'); return encodeURIComponent(value); }
export function workbenchQuery(input:Record<string,string|number|undefined>){const entries=Object.entries(input).filter((entry):entry is [string,string|number]=>entry[1]!==undefined);return entries.length?`?${entries.map(([key,value])=>`${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&')}`:'';}
export function outlineInput<T>(schema:z.ZodType<T>,input:unknown):T{const parsed=boundedOutlineSchema(schema,16384).safeParse(input);if(!parsed.success)throw new ApiError('INVALID_REQUEST');return parsed.data;}
export function formalSelection(query:OutlineFormalListQuery,revision:number,items:readonly {ref:OutlineFormalRef;plan:{id:string;version:number}}[]){return (query.revision===undefined||revision===query.revision)&&(query.limit===undefined||items.length<=query.limit)&&items.every(item=>(query.collection===undefined||item.ref.collection===query.collection)&&(query.planId===undefined||item.plan.id===query.planId));}
export function sameOutlineEntries<T>(left:readonly T[],right:readonly T[],key:(value:T)=>string){
  const ordered=(items:readonly T[])=>items.toSorted((a,b)=>key(a).localeCompare(key(b)));
  return JSON.stringify(ordered(left))===JSON.stringify(ordered(right));
}
export const boundedLedgerNativeResponse=<S extends z.ZodType>(schema:S)=>z.unknown().transform((input,ctx)=>{try{return snapshotJson(input,983040,131072);}catch{ctx.addIssue({code:'custom',message:'Native ledger response limit'});return z.NEVER;}}).pipe(schema);
export class ApiTransportBase {
  readonly #credential: string; readonly #transport: typeof fetch;
  constructor(token: string, transport: typeof fetch = fetch) {
    if (!/^cmry_[A-Za-z0-9_-]{43}$(?![\s\S])/.test(token)) throw new ApiError('INVALID_CREDENTIAL');
    this.#credential = token; this.#transport = transport;
  }
  protected async request<T>(path: string, schema: z.ZodType<T> | null, init: RequestInit = {}, workbench = false,decode?:(response:Response)=>Promise<T>): Promise<T> {
    let response: Response;
    try {
      const deadline = AbortSignal.timeout(30_000);
      const headers = new Headers(init.headers); headers.set('Authorization',`Bearer ${this.#credential}`);
      // WebIDL fetch rejects an arbitrary class receiver in real browsers; injected transports must stay unbound too.
      const transport = this.#transport;
      response = await transport(`/api/v1${path}`, { ...init, signal: init.signal ? AbortSignal.any([init.signal,deadline]) : deadline, mode: 'same-origin', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
        headers });
    } catch (error) { throw new ApiError(error instanceof Error && error.name === 'AbortError' ? 'CANCELLED' : error instanceof Error && error.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_FAILED'); }
    if (!response.ok) {
      const statusCodes: Record<number,string> = { 400: 'INVALID_INPUT', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'INPUT_LIMIT', 415: 'UNSUPPORTED_FORMAT', 422: 'MALFORMED_DOCUMENT', 503: 'STORAGE_FAILED' };
      if(workbench){
        const allowed:Record<string,number>={SCHEMA_UPGRADE_REQUIRED:409,PROJECT_BINDING_MISSING:409,PRINCIPAL_BINDING_MISSING:403,SOURCE_POLICY_MISSING:409,SNAPSHOT_STALE:409,WRITE_VERSION_CONFLICT:409,ASSET_NOT_READY:409,...(/\/generations\//.test(path)?{EXPIRED:409,FENCE_LOST:409}:{}),...(path.includes('/workbench/drafts')||path.includes('/workbench/request-receipts')||path.endsWith('/compensation-drafts')?{DRAFT_CONFLICT:409,IDEMPOTENCY_CONFLICT:409,DRAFT_ARCHIVED:409,DRAFT_DELETED:409,DRAFT_HAS_EXECUTION_HISTORY:409,REVISION_LIMIT:409}:{}),...(path.includes('/workbench/layout')||path.includes('/workbench/request-receipts')?{LAYOUT_CONFLICT:409,IDEMPOTENCY_CONFLICT:409,REVISION_LIMIT:409}:{}),...(path.includes('/line-comments/')?{SOURCE_CHANGED:409,THREAD_CONFLICT:409,THREAD_RESOLVED:409,IDEMPOTENCY_CONFLICT:409,UNAVAILABLE:503}:{})};
        try{const problem=z.strictObject({code:z.string(),requestId:Id}).safeParse(await response.json());if(problem.success&&allowed[problem.data.code]===response.status)throw new ApiError(problem.data.code);}catch(problem){if(problem instanceof ApiError)throw problem;}
      }
      throw new ApiError(statusCodes[response.status] ?? 'HTTP_FAILED');
    }
    if(decode)return decode(response);
    if (schema === null) return undefined as T;
    let data: unknown;
    try { data = await response.json(); } catch { throw new ApiError('BAD_RESPONSE'); }
    const parsed = schema.safeParse(data); if (!parsed.success) throw new ApiError('BAD_RESPONSE'); return parsed.data;
  }
  me() { return this.request('/me',Me); }
  protected workbenchRequest<T>(path:string,schema:z.ZodType<T>,init:RequestInit={}){return this.request(path,schema,init,true);}
  access(projectId: string, signal?: AbortSignal) { return this.request(`/projects/${id(projectId)}/access`,Access,signal ? { signal } : {}); }
  signOut() { return this.request<void>('/auth/sign-out',null,{method:'POST'}); }
}
