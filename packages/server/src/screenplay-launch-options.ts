import type {PostgresScreenplayStore,PostgresScreenplayGenerationStore} from '@camery/script/screenplay/node';
import type {DurableStore} from '@camery/durable';
import type {ScreenplayModelRuntime} from './screenplay-runtime.js';
import type {PostgresScreenplayTaskReadStore} from './screenplay-task-read-store.js';
import type {ScreenplayCatalogReader} from './screenplay-catalog.js';
import type {PostgresScreenplayProductionStore} from './screenplay-production-store.js';
import type {PostgresScreenplayAdoptionSource} from './projects/screenplay-adoption-source.js';

/** Deployment ports only. Neither a model profile nor a target tenant is accepted from HTTP. */
export interface ScreenplayLaunchOptions{
  readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly startsEnabled:boolean;
  readonly store:Pick<PostgresScreenplayGenerationStore,'read'|'start'|'isCurrent'>;
  readonly source:Pick<PostgresScreenplayStore,'read'|'describeSource'>;
  readonly tasks:Pick<DurableStore,'get'|'enqueue'>;
  readonly presetFor:ScreenplayModelRuntime['presetFor'];
  readonly taskEvidence?:Pick<PostgresScreenplayTaskReadStore,'read'>;
  readonly catalog?:ScreenplayCatalogReader;
  readonly production?:{readonly journal:Pick<PostgresScreenplayProductionStore,'read'|'list'>;readonly proofs:Pick<PostgresScreenplayAdoptionSource,'sourceBinding'|'handoff'>};
  readonly productionLaunch?:{readonly startsEnabled:boolean;readonly journal:Pick<PostgresScreenplayProductionStore,'read'|'put'>};
}
