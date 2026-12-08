import type {PostgresDocumentStore,PostgresScriptStore} from '@camery/ingest/node';
import type {OutlineStore} from '@camery/script/outline/node';
import type {PostgresAdaptationProductionStore} from './adaptation-production-store.js';
import type {BibleModelRuntime} from './bible-runtime.js';
import type {OutlineModelRuntime} from './outline-runtime.js';

/** Saves an explicit frozen intent only. No domain start, dispatch, model session or human decision ports. */
export interface AdaptationProductionStartOptions{
  readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly startsEnabled:boolean;
  readonly journal:Pick<PostgresAdaptationProductionStore,'read'|'put'>;
  readonly novels:Pick<PostgresDocumentStore,'read'>;
  readonly scripts:Pick<PostgresScriptStore,'read'>;
  readonly outlines:Pick<OutlineStore,'getBrief'>;
  readonly biblePresetFor:BibleModelRuntime['presetFor'];readonly outlinePresetFor:OutlineModelRuntime['presetFor'];
}
