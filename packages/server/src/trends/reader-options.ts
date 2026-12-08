import type {TrendDigestStore} from './contracts.js';
import type {PostgresTrendObservationReader} from './observation-reader.js';
import type {TrendReviewArchive} from './review-archive.js';
import type {DurableStore} from '@camery/durable';
import type {PostgresTrendDigestStore} from './repository.js';

/** Tenant-shared research data read through the existing project permission; no scheduler or intake write ports. */
export interface TrendReaderOptions{
  readonly tenantId:string;
  readonly digests:Pick<TrendDigestStore,'readDigest'|'readInbox'>;
  readonly observations?:Pick<PostgresTrendObservationReader,'readObservation'>;
  readonly archive?:Pick<TrendReviewArchive,'read'>;
  readonly journal?:Pick<DurableStore,'get'|'steps'>;
  readonly health?:Pick<PostgresTrendDigestStore,'listConfigurations'|'readCollectorHealth'>;
}
