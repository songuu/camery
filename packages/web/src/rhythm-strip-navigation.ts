import {compare,rational,seconds,subtract,type Rational} from '@camery/timeline';
import type {RhythmReport,RhythmSpan} from '@camery/ir/rhythm-strip';

type ExactTime=RhythmSpan['start'];
export const rhythmExactTime=(value:ExactTime)=>rational(BigInt(value.numerator),BigInt(value.denominator));
export interface RhythmViewport{start:Rational;end:Rational;duration:Rational}
export function rhythmViewport(spans:readonly RhythmSpan[]):RhythmViewport|null{
  if(!spans.length)return null;const start=rhythmExactTime(spans[0]!.start),end=rhythmExactTime(spans[spans.length-1]!.end);
  return {start,end,duration:subtract(end,start)};
}
/** Quantize only display pixels. Exact subtraction prevents a short late shot losing its width to large absolute seconds. */
export function rhythmPixelLength(view:RhythmViewport,duration:Rational):number{
  if(duration.numerator<0n||view.duration.numerator<=0n)return 0;
  return Number(duration.numerator*view.duration.denominator*1_000_000n/(duration.denominator*view.duration.numerator))/1000;
}
export function rhythmPixelAt(view:RhythmViewport,position:Rational):number|null{
  if(compare(position,view.start)<0||compare(position,view.end)>0)return null;
  return rhythmPixelLength(view,subtract(position,view.start));
}
/** Reading an estimated time is not a formal outline-to-shot mapping. Boundaries use [start,end), with the final end readable. */
export function rhythmSpanAtSecond(report:RhythmReport,second:number):RhythmSpan|null{
  if(!Number.isFinite(second)||second<0||!report.spans.length)return null;
  const point=seconds(second),last=report.spans[report.spans.length-1]!;
  if(compare(point,rhythmExactTime(report.spans[0]!.start))<0||compare(point,rhythmExactTime(last.end))>0)return null;
  let low=0,high=report.spans.length-1;
  while(low<high){const middle=Math.floor((low+high)/2);if(compare(point,rhythmExactTime(report.spans[middle]!.end))>=0)low=middle+1;else high=middle;}
  return report.spans[low]!;
}
