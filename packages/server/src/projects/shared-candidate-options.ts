import type {PostgresVersionStore} from '@camery/versioning/node';
import type {PostgresProjectIdentityStore} from './identity-map.js';
import type {PostgresProjectIntents} from './intent-store.js';
import type {ProjectApplication} from './application.js';
import type {OutlineAdoptionApplication} from './outline-adoption-application.js';
import type {ScreenplayAdoptionApplication} from './screenplay-adoption-application.js';
import type {PostgresSharedCandidateCatalog} from './shared-candidate-catalog.js';
import type {PostgresCandidateSnapshots} from './shared-candidate-snapshots.js';

/** Trusted internal composition. Pools, subjects, callbacks and source evidence never come from a command body. */
export interface SharedCandidateOptions{
  readonly tenantId:string;
  readonly identities:Pick<PostgresProjectIdentityStore,'resolveProject'|'resolvePrincipal'|'resolve'>;
  readonly versions:Pick<PostgresVersionStore,'read'>;
  readonly catalog:Pick<PostgresSharedCandidateCatalog,'list'|'find'>;
  readonly snapshots:Pick<PostgresCandidateSnapshots,'read'>;
  readonly workbench:Pick<ProjectApplication,'readBundle'|'adoptCandidate'|'rejectCandidate'|'previewSelection'|'prepareSelection'>&Partial<Pick<ProjectApplication,'candidateAgentOrigins'>>;
  readonly workbenchReceipts:Pick<PostgresProjectIntents,'findDecision'|'readDecisionReceipt'>;
  readonly outline?:Pick<OutlineAdoptionApplication,'readBundle'|'adoptCandidate'|'rejectCandidate'|'receiptMessages'>;
  readonly screenplay?:Pick<ScreenplayAdoptionApplication,'readBundle'|'candidate'|'adoptCandidate'|'rejectCandidate'|'receiptMessages'|'handoff'>&Partial<Pick<ScreenplayAdoptionApplication,'prepareScreenplay'>>;
}
