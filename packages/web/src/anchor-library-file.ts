import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ANCHOR_LIBRARY_BYTES,AnchorLibrarySchema} from '@camery/ir/anchors';
import {AnchorLibraryError,AnchorLibraryGraph} from '@camery/ir/anchor-graph';

export function captureAnchorLibrary(input:unknown):AnchorLibraryGraph{
  try{return new AnchorLibraryGraph(AnchorLibrarySchema.parse(snapshotJson(input,ANCHOR_LIBRARY_BYTES,20_000)));}
  catch(problem){
    if(problem instanceof AnchorLibraryError)throw problem;
    throw new AnchorLibraryError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_INPUT','local anchor file');
  }
}
export function readAnchorLibrary(bytes:Uint8Array):AnchorLibraryGraph{
  if(bytes.byteLength>ANCHOR_LIBRARY_BYTES)throw new AnchorLibraryError('INPUT_LIMIT','local anchor file bytes');
  let input:unknown;
  try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
  catch{throw new AnchorLibraryError('INVALID_INPUT','expected complete UTF-8 JSON');}
  return captureAnchorLibrary(input);
}
export function anchorLibraryBlob(graph:AnchorLibraryGraph):Blob{
  let blob=new Blob([JSON.stringify(graph.library,null,2)],{type:'application/json;charset=utf-8'});
  if(blob.size>ANCHOR_LIBRARY_BYTES)blob=new Blob([JSON.stringify(graph.library)],{type:'application/json;charset=utf-8'});
  if(blob.size>ANCHOR_LIBRARY_BYTES)throw new AnchorLibraryError('INPUT_LIMIT','exported local anchor file bytes');
  return blob;
}
export function newAnchorId():string{
  const now=Date.now();
  if(!Number.isSafeInteger(now)||now<0||now>281474976710655)throw new AnchorLibraryError('INVALID_INPUT','local ID timestamp');
  let value=BigInt(now);for(const byte of crypto.getRandomValues(new Uint8Array(10)))value=value*256n+BigInt(byte);
  const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ';let result='';
  for(let index=0;index<26;index++){result=alphabet[Number(value&31n)]+result;value>>=5n;}
  return result;
}
export function anchorLibraryMessage(problem:unknown):string{
  if(!(problem instanceof AnchorLibraryError))return '本地操作未完成；现有草案保持不变。';
  const messages={INVALID_INPUT:'内容不符合锚点草案格式。请检查名称、说明、版本和媒体引用。',INVALID_GRAPH:'引用图不完整，或存在重复标识、错误根版本、历史链或媒体类型。',INPUT_LIMIT:'文件或引用图超过处理上限；本次操作未应用。',CONFLICT:'头版本已变化，或目标就是当前版本；请重新预览。',NOT_FOUND:'所选对象或确切版本已不存在，请重新选择。'};
  return messages[problem.code];
}
