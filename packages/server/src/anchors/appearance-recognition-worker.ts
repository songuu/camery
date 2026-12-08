import {DurableWorker,type DurableStore,type PostgresDurableStore} from '@camery/durable';
import {Name} from '@camery/agents';
import {AppearanceRecognitionTaskReferenceSchema,APPEARANCE_RECOGNITION_WORKFLOW,APPEARANCE_RECOGNITION_WORKFLOW_VERSION} from '@camery/ir/appearance-recognition-run';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {appearanceRecognitionTaskId,appearanceRecognitionDigest as hash} from './appearance-recognition-record.js';
import {createAppearanceRecognitionWorkflow,type AppearanceRecognitionWorkflowOptions} from './appearance-recognition-workflow.js';
import type {PostgresAppearanceRecognitionRead} from './appearance-recognition-read.js';

/** Exact original dispatch only. Registration does not claim work, enqueue, reserve or make a model request. */
export function createAppearanceRecognitionWorker(options:AppearanceRecognitionWorkflowOptions&{readonly journal:DurableStore&Partial<Pick<PostgresDurableStore,'resumeRecordedTask'>>;readonly recovery?:Pick<PostgresAppearanceRecognitionRead,'readKnownTail'|'assertResumeInTransaction'>}){
  const tenantId=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema.shape.tenantId,options.tenantId,'appearance recognition dispatch tenant',1024),journal=options.journal,get=journal.get.bind(journal),resume=journal.resumeRecordedTask?.bind(journal),readTail=options.recovery?.readKnownTail.bind(options.recovery),assertTail=options.recovery?.assertResumeInTransaction.bind(options.recovery),worker=new DurableWorker(journal,{leaseMs:30_000,runTimeoutMs:900_000,retryDelayMs:1000,maxSteps:8});worker.register(createAppearanceRecognitionWorkflow(options));
  const capture=(input:unknown)=>{const reference=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,input,'appearance recognition worker original',8192);if(reference.tenantId!==tenantId)throw new ProjectApplicationError('NOT_FOUND','appearance recognition configured dispatch tenant');return reference;};
  async function original(reference:ReturnType<typeof capture>){
    const key={tenantId:reference.tenantId,taskId:appearanceRecognitionTaskId(reference)},task=await get(key);
    if(!task||task.tenantId!==key.tenantId||task.taskId!==key.taskId||task.workflow!==APPEARANCE_RECOGNITION_WORKFLOW||task.version!==APPEARANCE_RECOGNITION_WORKFLOW_VERSION||task.maxAttempts!==1||hash(task.input)!==hash(reference))throw new ProjectApplicationError('CONFLICT','appearance recognition actual original dispatch');
    return {key,task};
  }
  return Object.freeze({
    async resumeKnownTail(input:unknown,actorInput:string){
      const reference=capture(input),actorId=captureProjectCommand(Name,actorInput,'recognition original tail actor',1024),{key}=await original(reference);
      if(!resume||!readTail||!assertTail)return {state:'replay_unavailable' as const};
      const observed=await readTail(reference);if(observed.state!=='known_paid_tail')return observed;
      const proof=observed.proof,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
      try{
        const result=await resume({...key,actorId,workflow:APPEARANCE_RECOGNITION_WORKFLOW,version:APPEARANCE_RECOGNITION_WORKFLOW_VERSION,inputFingerprint:hash(reference),expectedFence:proof.expectedFence,reason:'APPEARANCE_KNOWN_PAID_TAIL_REPLAY',completedExternal:proof.completedExternal},client=>assertTail(client,proof,controller.signal));
        return {state:result.replayed?'original_replay_recorded' as const:'queued_for_original_replay' as const,taskId:key.taskId,generatedDigest:proof.generatedDigest,model:'not_called' as const,budget:'not_loaded' as const};
      }finally{clearTimeout(timer);}
    },
    async runOriginal(input:unknown,workerInput:string){
      const reference=capture(input),workerId=captureProjectCommand(Name,workerInput,'appearance recognition worker identity',1024),{key}=await original(reference);
      // Unknown/closed tasks remain untouched. No runOne fallback, retry resolution or replacement task.
      return worker.runTask(Object.freeze(key),workerId);
    }
  });
}
