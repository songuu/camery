import {z} from 'zod';
import {EditorialRowSchema} from '@camery/ir/editorial-review';
import {sharedValueBytes} from '../projects/shared-candidate-values.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

function scalar(value:unknown,max:number):string|null{return typeof value==='string'&&value.length<=max?value:null;}
export function editorialBytes(input:unknown){
  if(input===null||typeof input!=='object'||Array.isArray(input))throw new ProjectApplicationError('STORAGE_FAILED','editorial record shape');
  return sharedValueBytes('editorial_record',input as Record<string,unknown>);
}
export function editorialRow(section:string,input:unknown,index:number):z.infer<typeof EditorialRowSchema>{
  const data=editorialBytes(input),record=data.value,object=(value:unknown):Record<string,unknown>|null=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
  const waiver=section==='waivers'?object(record['waiver']):null,finding=waiver?object(record['finding']):null,issue=object((finding??record)['issue'])??finding??record;
  return EditorialRowSchema.parse({id:`${section}:${index}`,index,label:scalar(waiver?.['findingId']??record['id'],512)??`${section} ${index+1}`,summary:{code:scalar((finding??record)['code'],512),severity:scalar(issue['severity']??record['risk'],128),text:scalar(waiver?.['reason']??issue['problem']??record['reason']??record['text'],8000),path:scalar(issue['path']??record['path'],2048),outcome:waiver?'retained_with_reason':scalar(record['verdict']??record['decision'],128)},record:data.bytes.length<=16384?{encoding:'inline',value:data.value,digest:data.digest,byteLength:data.bytes.length}:{encoding:'base64url-json-utf8',digest:data.digest,byteLength:data.bytes.length}});
}
