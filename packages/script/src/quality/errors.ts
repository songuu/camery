export class QualityError extends Error{
  override readonly name='QualityError';
  constructor(readonly code:'INVALID_INPUT'|'INPUT_LIMIT'|'INVALID_REFERENCE'|'INCOMPLETE'|'CONFLICT'|'FORBIDDEN'|'NOT_FOUND'|'STORAGE_FAILED',readonly operation:string,readonly path:string){super(`Quality ${operation} failed (${code}) at ${path}`);}
}
