import {IntakeIdSchema,TrendIntakeEnvelopeSchema,TrendIntakeReceiptSchema} from '@camery/ir/trend-intake';
import {createTrendIntakeAdapters,type CollectorContextResolver} from './adapters.js';
import type {TrendIntakeApplication} from './application.js';
import {CollectorContextSchema,IntakeError} from './contracts.js';
import {intakeSnapshot} from './data.js';

export interface TrendIntakeHostOptions{
  readonly tenantId:string;
  readonly application:Pick<TrendIntakeApplication,'submit'>;
  readonly resolveContext:CollectorContextResolver;
}
/** One tenant-bound host port for all four transports, without a default collector or credential source. */
export function createTrendIntakeHost(options:TrendIntakeHostOptions){
  const tenant=IntakeIdSchema.safeParse(options.tenantId);
  if(!tenant.success||typeof options.application?.submit!=='function'||typeof options.resolveContext!=='function')throw new IntakeError('INVALID_INPUT','host options');
  const tenantId=tenant.data,submit=options.application.submit.bind(options.application),resolveContext=options.resolveContext.bind(options);
  return Object.freeze(createTrendIntakeAdapters({submit:async(context,input)=>{
    const captured=intakeSnapshot(input),command=TrendIntakeEnvelopeSchema.safeParse(captured);
    if(!command.success)throw new IntakeError('INVALID_INPUT','host envelope');
    const expected={collectorId:context.collectorId,idempotencyKey:command.data.idempotencyKey,dryRun:command.data.dryRun,count:command.data.items.length};
    const value=await submit(context,captured);
    try{
      const receipt=TrendIntakeReceiptSchema.parse(intakeSnapshot(value));
      if(receipt.tenantId!==tenantId||receipt.collectorId!==expected.collectorId||receipt.idempotencyKey!==expected.idempotencyKey||receipt.dryRun!==expected.dryRun||receipt.items.length!==expected.count)throw new Error('Receipt binding');
      return receipt;
    }catch{throw new IntakeError('STORAGE_FAILED','host receipt');}
  }},async invocation=>{
    const context=CollectorContextSchema.parse(intakeSnapshot(await resolveContext(invocation)));
    if(context.tenantId!==tenantId)throw new IntakeError('COLLECTOR_MISMATCH','host tenant');
    Object.freeze(context.allowedPlatforms);return Object.freeze(context);
  }));
}
