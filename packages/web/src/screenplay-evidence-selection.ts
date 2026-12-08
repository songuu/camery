/** Textarea selection uses LF-normalized offsets; citations must retain original CRLF/CR characters. */
export function mapScreenplayEvidenceRange(source:string,display:string,start:number,end:number):{start:number;end:number}|null{
  const normalized=source.replace(/\r\n?/g,'\n');
  if(display!==normalized||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>display.length)return null;
  let raw=0,shown=0,originalStart=start===0?0:-1;
  while(shown<end){raw+=source.charCodeAt(raw)===13&&source.charCodeAt(raw+1)===10?2:1;shown++;if(shown===start)originalStart=raw;}
  return originalStart<0?null:{start:originalStart,end:raw};
}
