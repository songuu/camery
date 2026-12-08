import {TrendsError} from './contracts.js';

const DAY=86_400_000;
export function trendDate(input:string):string{
  if(typeof input!=='string'||!/^\d{4}-\d\d-\d\d$(?![\s\S])/.test(input)||!Number.isFinite(Date.parse(input+'T00:00:00Z'))||new Date(input+'T00:00:00Z').toISOString().slice(0,10)!==input)throw new TrendsError('INVALID_INPUT','local date');
  return input;
}
export function shiftTrendDate(date:string,days:number):string{
  trendDate(date);if(!Number.isSafeInteger(days)||Math.abs(days)>3660)throw new TrendsError('INVALID_INPUT','date shift');
  const shifted=new Date(Date.parse(date+'T00:00:00Z')+days*DAY).toISOString();if(shifted.length!==24)throw new TrendsError('INVALID_INPUT','date range');return shifted.slice(0,10);
}
function formatter(timeZone:string){try{return new Intl.DateTimeFormat('en-CA',{timeZone,calendar:'iso8601',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});}catch{throw new TrendsError('INVALID_INPUT','tenant time zone');}}
function local(at:number,format:Intl.DateTimeFormat){const parts=format.formatToParts(new Date(at)),get=(kind:string)=>parts.find(part=>part.type===kind)?.value??'';return {date:`${get('year')}-${get('month')}-${get('day')}`,minute:Number(get('hour'))*60+Number(get('minute'))};}
/** Locate local calendar boundaries rather than adding 24 hours across daylight-saving changes. */
function boundary(date:string,format:Intl.DateTimeFormat):number{
  const nominal=Date.parse(trendDate(date)+'T00:00:00Z');let low=nominal-2*DAY,high=nominal+2*DAY;
  while(low<high){const middle=Math.floor((low+high)/2);if(local(middle,format).date<date)low=middle+1;else high=middle;}
  return low;
}
export function trendDayWindow(date:string,timeZone:string){
  const format=formatter(timeZone),start=boundary(date,format),end=boundary(shiftTrendDate(date,1),format);
  if(local(start,format).date!==date||end<=start)throw new TrendsError('INVALID_INPUT','nonexistent local date');
  return {windowStart:new Date(start).toISOString(),windowEnd:new Date(end).toISOString()};
}
/** A day's report is due the following local morning. Repeated wall times choose the first occurrence; a skipped time advances to the next valid minute. */
export function digestDueAt(date:string,config:{timeZone:string;hour:number;minute:number}):Date{
  if(!Number.isInteger(config.hour)||config.hour<0||config.hour>23||!Number.isInteger(config.minute)||config.minute<0||config.minute>59)throw new TrendsError('INVALID_INPUT','delivery time');
  const format=formatter(config.timeZone),next=shiftTrendDate(date,1),start=boundary(next,format),end=boundary(shiftTrendDate(date,2),format),target=config.hour*60+config.minute;
  for(let at=start;at<end;at+=60_000)if(local(at,format).minute>=target)return new Date(at);
  // Entire local dates can be skipped by a zone transition; deliver at the first instant of the following available date.
  return new Date(end);
}
export function nextTrendDate(date:string,timeZone:string):string{
  const format=formatter(timeZone);let next=shiftTrendDate(date,1);
  for(let attempt=0;attempt<3;attempt++){const start=boundary(next,format);if(local(start,format).date===next)return next;next=shiftTrendDate(next,1);}
  throw new TrendsError('INVALID_INPUT','next local date');
}
