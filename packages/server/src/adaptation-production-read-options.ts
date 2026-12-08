import type {BibleStore} from '@camery/bible/node';
import type {OutlineStore} from '@camery/script/outline/node';
import type {PostgresAdaptationProductionStore} from './adaptation-production-store.js';

/** Read-only deployment ports. No model configuration, start, journal put or human-decision capability. */
export interface AdaptationProductionReadOptions{
  readonly tenantId:string;readonly projectId:string;
  readonly journal:Pick<PostgresAdaptationProductionStore,'read'|'list'>;
  readonly bible:Pick<BibleStore,'read'|'isCurrent'>;
  readonly outlines:Pick<OutlineStore,'read'|'getBrief'>;
}
