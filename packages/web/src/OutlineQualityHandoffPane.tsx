import {useEffect,useRef} from 'react';
import type {OutlineQualityReference} from './quality-source-navigation.js';

interface Props{active:boolean;blocked:boolean;runId:string;candidate:OutlineQualityReference|null;reviewed:OutlineQualityReference|null;onOpen:(reference:OutlineQualityReference)=>void}
/** Navigation is separate from reading or creating a review; a late click cannot select an earlier record. */
export function OutlineQualityHandoffPane({active,blocked,runId,candidate,reviewed,onOpen}:Props){
  const alive=useRef(true),binding=useRef({active,blocked,runId,candidate,reviewed,onOpen});binding.current={active,blocked,runId,candidate,reviewed,onOpen};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const open=(variant:'candidate'|'reviewed')=>{const reference=variant==='candidate'?candidate:reviewed,current=binding.current;if(!alive.current||!current.active||current.blocked||current.runId!==runId||!reference||current[variant]!==reference)return;current.onOpen(reference);};
  return <section className="outline-incoming-source" aria-label="五件套质量审稿来源"><p className="outline-navigation-kicker">NEXT / 三轮审稿</p><h2>把这份五件套交给审稿</h2><p>带入原候选，或已保存的人审版本。到审阅页明确读取来源并确认后，才会创建质量运行。</p><p>当前记录 {runId}</p><div className="outline-incoming-actions"><button type="button" disabled={!active||blocked||!candidate} onClick={()=>open('candidate')}>带入未审阅的原候选</button><button type="button" disabled={!active||blocked||!reviewed} onClick={()=>open('reviewed')}>带入已保存的人审版本</button></div>{!candidate&&!reviewed&&<p>当前没有可带入的版本：请先等待记录读取完成，或刷新后核对来源和人审结果。被拒绝的稿件不能进入审稿。</p>}<p>原候选已有审阅时，请明确选择已保存的人审版本；编辑草稿不会作为来源带入。</p></section>;
}
