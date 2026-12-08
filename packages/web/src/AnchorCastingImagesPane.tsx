import {useEffect,useRef,useState} from 'react';
import type {AnchorCastingProgress} from '@camery/ir/anchor-casting-progress';
import {ApiClient,ApiError} from './api.js';
import './anchor-casting-images.css';

interface Props{client:ApiClient;progress:AnchorCastingProgress;active:boolean;selectionBlocked?:boolean;onSelect?:(candidateId:string)=>void}
type Preview={epoch:number;id:string;index:number;seed:number;url:string;archiveDigest:string;width:number;height:number;specification:'matched'|'mismatch'};
function message(error:unknown){const code=error instanceof ApiError?error.code:'UNKNOWN';return ({NOT_FOUND:'原归档图片暂不可读；没有重新生成或补占位图。',CONFLICT:'原归档回执已不匹配，请重新读取原任务进度。',BAD_RESPONSE:'实际字节、类型或原归档摘要不匹配，没有展示该图。',INPUT_LIMIT:'图片超过本次原归档字节预算，没有截断展示。',HASH_FAILED:'图片 SHA 未能确认，没有展示该图。',CANCELLED:'图片读取已取消，原归档不受影响。',TIMEOUT:'图片读取超时，原归档仍按原标识保留。',FORBIDDEN:'当前身份不能读取这份原候选。',UNAUTHENTICATED:'连接已失效，请回到原身份后恢复。',SOURCE_POLICY_MISSING:'宿主尚未开放原图片读取。',DECODE_UNAVAILABLE:'当前浏览器缺少所需图像解码能力，未创建预览。'} as Record<string,string>)[code]??'图片读取或浏览器解码未完成；原候选没有被替换或重新生成。';}

/** At most two explicitly read originals. No automatic fetch, transforms, file paths or adoption side effects. */
export function AnchorCastingImagesPane({client,progress,active,selectionBlocked=false,onSelect}:Props){
  const ref=progress.reference,key=JSON.stringify([ref,progress.digest]),binding=useRef({key,client,active,epoch:0});
  if(binding.current.key!==key||binding.current.client!==client||binding.current.active!==active)binding.current={key,client,active,epoch:binding.current.epoch+1};
  const epoch=binding.current.epoch,alive=useRef(false),items=useRef<Preview[]>([]),operation=useRef<{epoch:number;id:string;controller:AbortController}|null>(null);
  const [previews,setPreviews]=useState<Preview[]>([]),[busy,setBusy]=useState<string|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null);
  const dispose=()=>{for(const preview of items.current)URL.revokeObjectURL(preview.url);items.current=[];};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();dispose();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;dispose();setPreviews([]);setBusy(null);setError(null);},[epoch]);
  const visible=active?previews.filter(value=>value.epoch===epoch):[],working=busy!==null&&operation.current?.epoch===epoch;
  function currentEpoch(){return alive.current&&binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active;}
  function remove(id:string,url?:string){
    if(!currentEpoch())return;const old=items.current.find(value=>value.id===id&&value.epoch===epoch&&(url===undefined||value.url===url));if(!old)return;
    URL.revokeObjectURL(old.url);items.current=items.current.filter(value=>value!==old);setPreviews([...items.current]);
  }
  async function load(id:string){
    if(!currentEpoch()||operation.current||items.current.length>=2||items.current.some(value=>value.id===id))return;
    const candidate=progress.candidates.find(value=>value.id===id),archive=candidate?.archive;if(!candidate||!archive)return;
    const selected={id,index:candidate.index,seed:candidate.seed,archiveDigest:archive.digest,width:archive.image.width,height:archive.image.height,specification:archive.specification},ticket={epoch,id,controller:new AbortController()};operation.current=ticket;setBusy(id);setError(null);
    const current=()=>currentEpoch()&&operation.current===ticket&&!ticket.controller.signal.aborted;
    let bitmap:ImageBitmap|undefined;
    try{
      if(typeof createImageBitmap!=='function')throw new ApiError('DECODE_UNAVAILABLE');
      const blob=await client.readAnchorCastingImage(ref.projectKey,progress,id,ref.tenantId,ref.subjectId,ticket.controller.signal);if(!current())return;
      bitmap=await createImageBitmap(blob);if(!current())return;
      // Record dimensions remain the original decoder's pixel facts; browser EXIF orientation must not rewrite them.
      if(bitmap.width<1||bitmap.height<1||bitmap.width>16_384||bitmap.height>16_384||bitmap.width*bitmap.height>67_108_864)throw new ApiError('BAD_RESPONSE');
      bitmap.close();bitmap=undefined;
      const url=URL.createObjectURL(blob),preview={...selected,epoch:ticket.epoch,url};items.current=[...items.current,preview];setPreviews([...items.current]);
    }catch(problem){if(current())setError({epoch:ticket.epoch,text:message(problem)});}
    finally{bitmap?.close();if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(null);}}
  }
  function displayFailed(preview:Preview){if(!currentEpoch()||!items.current.some(value=>value.url===preview.url))return;remove(preview.id,preview.url);setError({epoch,text:'字节已读取，但浏览器未能显示这张图；原归档没有被修改。'});}
  function select(preview:Preview){if(!onSelect||selectionBlocked||!currentEpoch()||preview.specification!=='matched'||!items.current.some(value=>value.url===preview.url&&value.epoch===epoch))return;onSelect(preview.id);}
  return <section className="anchor-casting-images" aria-label="真实候选图片并排"><header><span>CASTING / ORIGINAL IMAGES</span><h4>把两张原图放在一起看</h4><p>手动读取至多两张已归档原图。只在本地并排，不修改候选、预占预算或采用锚点。</p></header>
    <div className="anchor-casting-image-choices">{progress.candidates.map(row=><button type="button" key={row.id} disabled={!active||working||!row.archive||visible.some(value=>value.id===row.id)||visible.length>=2} onClick={()=>{void load(row.id);}}>候选 {row.index+1} · 种子 {row.seed}{working&&busy===row.id?' · 读取中':!row.archive?' · 尚无完成归档':visible.some(value=>value.id===row.id)?' · 已在并排':''}</button>)}</div>
    {visible.length===0&&<p>尚未读取图片字节。请选择已有完成归档的候选；这里没有示例图或占位候选。</p>}
    {visible.length>=2&&<p>已放入两张原图；可先移出一张，再读取其他候选。</p>}
    {visible.length>0&&<div className="anchor-casting-image-comparison">{visible.toSorted((a,b)=>a.index-b.index).map(preview=><figure key={preview.url}><img src={preview.url} alt={`候选 ${preview.index+1}，固定种子 ${preview.seed} 的原始归档图片`} onError={()=>displayFailed(preview)}/><figcaption><strong>候选 {preview.index+1} · 种子 {preview.seed}</strong><p>原记录像素 {preview.width} × {preview.height} · {preview.specification==='matched'?'尺寸符合准备规格':'尺寸不符，保留原结果'}</p><button type="button" onClick={()=>remove(preview.id,preview.url)}>移出并排</button>{onSelect&&<button type="button" disabled={selectionBlocked||working||preview.specification!=='matched'} onClick={()=>select(preview)}>选择此原图准备候选</button>}</figcaption></figure>)}</div>}
    {active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}
    <p className="anchor-native-note">本区仅展示字节与原归档 SHA 对应、且经过浏览器解码的原图；读取成功不等于艺术质量、权利、预算结算或正式采用通过。移出仅释放本地预览。</p>
  </section>;
}
