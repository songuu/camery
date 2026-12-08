import type {PostgresProjectIdentityStore} from './identity-map.js';
import type {PostgresVersionStore} from '@camery/versioning/node';
import type {PostgresContinuityStore} from '@camery/script/continuity/node';
import type {PostgresContinuityProjectIntents} from './continuity-intent-store.js';
import type {ContinuityAdoptionSource} from './continuity-adoption-source.js';

/** Internal composition only. Native stores, identity allocation and proof readers never come from a command. */
export interface ContinuityAdoptionOptions{
  readonly tenantId:string;
  readonly identities:Pick<PostgresProjectIdentityStore,'resolve'|'resolveProject'|'resolvePrincipal'>;
  readonly versions:Pick<PostgresVersionStore,'read'|'submitWithReceipt'|'adoptGuarded'|'rejectWithReceipt'>;
  readonly intents:Pick<PostgresContinuityProjectIntents,'findCandidate'|'candidateForChange'|'putCandidate'|'findDecision'|'putDecision'|'readPreparationReceipt'|'readDecisionReceipt'|'preparationReceiptWriter'|'decisionReceiptWriter'>;
  readonly source:ContinuityAdoptionSource;
  readonly continuity:Pick<PostgresContinuityStore,'readForAdoption'>&Partial<Pick<PostgresContinuityStore,'describeSource'>>;
  readonly newId:()=>string;
  readonly now?:()=>string;
}
