import type {PostgresPrecheckStore} from '@camery/compliance/node';
import type {PostgresQualityStore} from '@camery/script/quality/node';
import type {PostgresScreenplayStore,PostgresScreenplayGenerationStore} from '@camery/script/screenplay/node';
import type {PostgresContinuityStore} from '@camery/script/continuity/node';
import type {PostgresScreenplayAdoptionSource} from '../projects/screenplay-adoption-source.js';
import type {EditorialRunCatalogReader} from './run-catalog.js';

/** Trusted report ports and explicit review writes; never start models or relay the blackboard. */
export interface EditorialOptions{
  readonly tenantId:string;
  readonly runCatalog?:EditorialRunCatalogReader;
  readonly screenplay?:Pick<PostgresScreenplayStore,'read'>&Partial<Pick<PostgresScreenplayStore,'review'|'describeSource'|'prepare'>>;
  readonly screenplayReviewEnabled?:boolean;
  readonly screenplayGenerations?:Pick<PostgresScreenplayGenerationStore,'read'|'isCurrent'>&Partial<Pick<PostgresScreenplayGenerationStore,'deliver'>>;
  readonly screenplayGenerationDeliveryEnabled?:boolean;
  readonly screenplayPrepareEnabled?:boolean;
  readonly screenplayProofs?:Pick<PostgresScreenplayAdoptionSource,'handoff'|'adoptionProof'>;
  readonly continuity?:Pick<PostgresContinuityStore,'describeSource'|'prepare'|'read'>&Partial<Pick<PostgresContinuityStore,'confirm'>>;
  readonly screenplayLedgerPrepareEnabled?:boolean;
  readonly screenplayLedgerReviewEnabled?:boolean;
  readonly compliance?:Pick<PostgresPrecheckStore,'read'|'readBatch'|'readReview'|'isCurrent'>&Partial<Pick<PostgresPrecheckStore,'review'>>;
  readonly quality?:Pick<PostgresQualityStore,'read'|'readBatch'|'isCurrent'>&Partial<Pick<PostgresQualityStore,'readWaivers'|'waive'|'readResolution'|'resolveCycle'|'consumeCurrent'>>;
  readonly reasonWritingEnabled?:boolean;
  readonly resolutionWritingEnabled?:boolean;
  readonly complianceWritingEnabled?:boolean;
  readonly now?:()=>string;
}
