export class TrendRuleError extends Error{
  override readonly name='TrendRuleError';
  constructor(readonly operation:string){super(`Trend rules ${operation} failed (INVALID_INPUT)`);}
}

function timestampParts(value:string):{seconds:number;fraction:string}{
  const parts=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if(!parts)throw new TrendRuleError('observation timestamp');
  // Normalize the offset using whole seconds; Date must never consume the original fractional digits.
  const seconds=Date.parse(`${parts[1]}:${parts[2]??'00'}${parts[4]}`);
  if(!Number.isFinite(seconds))throw new TrendRuleError('observation timestamp');
  return {seconds,fraction:parts[3]??''};
}

/** Ascending instant comparison without truncating the arbitrary precision allowed by the intake protocol. */
export function compareTrendTimestamps(left:string,right:string):number{
  const a=timestampParts(left),b=timestampParts(right);
  if(a.seconds!==b.seconds)return a.seconds<b.seconds?-1:1;
  const length=Math.max(a.fraction.length,b.fraction.length),aFraction=a.fraction.padEnd(length,'0'),bFraction=b.fraction.padEnd(length,'0');
  return aFraction<bFraction?-1:aFraction>bFraction?1:0;
}

interface ObservationTime{record:{collectedAt:string};receivedAt:string;signalId:string}
/** Delayed delivery cannot replace a newer collection; receiving time and immutable ID only break exact ties. */
export function compareNewestTrendObservations(left:ObservationTime,right:ObservationTime):number{
  return compareTrendTimestamps(right.record.collectedAt,left.record.collectedAt)
    ||compareTrendTimestamps(right.receivedAt,left.receivedAt)
    ||(left.signalId<right.signalId?-1:left.signalId>right.signalId?1:0);
}
