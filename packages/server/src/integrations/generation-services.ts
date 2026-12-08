import type {Pool} from 'pg';
import type {ModelModeRegistry} from '@camery/model-modes';
import type {DurableStore} from '@camery/durable';
import type {LocalCastingReferenceFiles} from '../anchors/casting-reference-files.js';
import type {PostgresWorkbenchGenerationLinks} from '../workbench/generation-link-store.js';
import {PostgresGenerationStore,type GenerationLedgerOptions} from './generation-store.js';
import {PostgresGenerationExecutionStore} from './generation-execution-store.js';
import {PostgresGenerationInputSource} from './generation-input-source.js';
import {PostgresGenerationInputs} from './generation-inputs.js';
import {createGenerationConnections,type GenerationConnections} from './generation-connections.js';
import {createGenerationWorkflow,type GenerationWorkflowPorts,type GenerationWorkflowLimitsSchema} from './generation-workflow.js';
import {GenerationOutboxRelay} from './generation-outbox.js';
import {PostgresGenerationMediaStore} from './generation-media-store.js';
import {PostgresGenerationSelections} from './generation-selection-store.js';
import {GenerationArchiver} from './generation-archive.js';
import type {CastingImageProbeSchema} from '../anchors/casting-execution.js';
import type {z} from 'zod';
import {PostgresGenerationTasks} from './generation-tasks.js';
import {PostgresGenerationTaskRecovery,type GenerationTaskRecoveryPorts} from './generation-task-recovery.js';
import {PostgresGenerationCancellation} from './generation-cancellation.js';
import {PostgresGenerationCandidateReviews} from './generation-candidate-review.js';

/** Explicit host composition only. No migration, role changes, file reads, probe process, provider I/O, task enqueue or worker startup. */
export function createGenerationServices(input:{
  pool:Pool;ledger:GenerationLedgerOptions;configuration:unknown;workflows:readonly {connectionId:string;bytes:Uint8Array}[];modes:Pick<ModelModeRegistry,'resolve'>;
  links:Pick<PostgresWorkbenchGenerationLinks,'readInTransaction'>;files:Pick<LocalCastingReferenceFiles,'readPinned'>;probe:{probe(bytes:Uint8Array,signal:AbortSignal):Promise<z.infer<typeof CastingImageProbeSchema>>};
  installedConnections?:GenerationConnections;
  recovery?:GenerationTaskRecoveryPorts;
  gates:Pick<GenerationWorkflowPorts,'beforeSubmit'|'beforeObserve'|'acquireResources'|'releaseResources'>|((context:{execution:PostgresGenerationExecutionStore;inputs:PostgresGenerationInputs})=>Pick<GenerationWorkflowPorts,'beforeSubmit'|'beforeObserve'|'acquireResources'|'releaseResources'>);limits:z.infer<typeof GenerationWorkflowLimitsSchema>;
}){
  const pool=input.pool,connections=input.installedConnections??createGenerationConnections({configuration:input.configuration,workflows:input.workflows,modes:input.modes}),ledger=new PostgresGenerationStore(pool,input.ledger),execution=new PostgresGenerationExecutionStore(pool,ledger),source=new PostgresGenerationInputSource(pool,input.files),inputs=new PostgresGenerationInputs(pool,connections,input.links,source,input.probe),gates=typeof input.gates==='function'?input.gates({execution,inputs}):input.gates,beforeSubmit=gates.beforeSubmit.bind(gates),beforeObserve=gates.beforeObserve.bind(gates);
  const workflow=createGenerationWorkflow({store:execution,...(gates.acquireResources?{acquireResources:gates.acquireResources.bind(gates)}:{}),...(gates.releaseResources?{releaseResources:gates.releaseResources.bind(gates)}:{}),async resolve(frame,signal){signal.throwIfAborted();return connections.resolve(frame.prepared.scope,frame.prepared.input.connection);},async beforeSubmit(frame,lease,signal){await beforeSubmit(frame,lease,signal);await inputs.assertAvailable(frame.prepared,signal);},beforeObserve},input.ledger.workflow,input.limits);
  const media=new PostgresGenerationMediaStore(pool,input.ledger.newId.bind(input.ledger)),selections=new PostgresGenerationSelections(pool,media),archiver=new GenerationArchiver(execution,media,connections,input.probe);
  const recovery=input.recovery?new PostgresGenerationTaskRecovery(pool,execution,media,input.recovery):undefined,cancellation=input.recovery?new PostgresGenerationCancellation(pool,execution,input.recovery):undefined,tasks=new PostgresGenerationTasks(pool,media,recovery,cancellation,selections);
  const reviews=new PostgresGenerationCandidateReviews(pool,media);
  return Object.freeze({ledger,execution,tasks,reviews,recovery,cancellation,inputs,connections,workflow,media,selections,archiver,projectOptions:Object.freeze({integrationGenerations:ledger,generationExecution:execution,frameGenerationInputs:inputs,frameGenerationConnections:connections,generationMedia:media,generationSelections:selections,generationCandidateReviews:reviews,generationTasks:tasks,...(recovery?{generationTaskRecovery:recovery}:{}),...(cancellation?{generationCancellation:cancellation}:{})}),relay(durable:Pick<DurableStore,'enqueue'>,owner:string,leaseMs:number){return new GenerationOutboxRelay(pool,durable,owner,leaseMs);}});
}
