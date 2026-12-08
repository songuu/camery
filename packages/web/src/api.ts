import { WorkbenchCastingApi } from './api/workbench-casting.js';
export { ApiError, type Identity } from './api/core.js';

/** Authenticated same-origin browser transport composed from domain-scoped API modules. */
export class ApiClient extends WorkbenchCastingApi {}
