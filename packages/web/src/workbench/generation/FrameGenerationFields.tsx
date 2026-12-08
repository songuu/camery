import {useMemo,useState} from 'react';
import {frameModeKey,type FrameGenerationDraft,type FrameGenerationForm} from './draft.js';
import {frameCapabilityNotes,frameModeSuggestions,selectedFrameMode} from './capability-notes.js';

function Choices({label,values,onChoose}:{label:string;values:string[];onChoose:(index:number)=>void}){
  const [page,setPage]=useState(0),at=Math.min(page,Math.max(0,Math.ceil(values.length/20)-1));
  if(!values.length)return null;
  return <section className="frame-generation-choices"><h5>{label} · {values.length} 项声明值</h5><div>{values.slice(at*20,at*20+20).map((value,index)=><button type="button" key={at*20+index} onClick={()=>onChoose(at*20+index)}>采用 {value}</button>)}</div>{values.length>20&&<nav aria-label={label+'分页'}><button type="button" disabled={at===0} onClick={()=>setPage(at-1)}>上一页</button><span>{at+1}/{Math.ceil(values.length/20)}</span><button type="button" disabled={(at+1)*20>=values.length} onClick={()=>setPage(at+1)}>下一页</button></nav>}</section>;
}

export function FrameGenerationFields({draft,disabled,onChange,compiled=false}:{draft:FrameGenerationDraft;disabled:boolean;onChange:(form:FrameGenerationForm)=>void;compiled?:boolean}){
  const form=draft.form,mode=selectedFrameMode(draft),suggestions=useMemo(()=>frameModeSuggestions(mode),[mode]),notes=useMemo(()=>frameCapabilityNotes(draft,compiled),[draft,compiled]);
  const change=(field:Exclude<keyof FrameGenerationForm,'mode'>,value:string)=>onChange({...form,[field]:value});
  const modeKey=form.mode?frameModeKey(form.mode):'',entries=draft.catalog?.entries??[],key=mode?frameModeKey(mode.pin):'none';
  return <><fieldset disabled={disabled}><legend>关键帧生成草稿 · 尚未准备或提交</legend>
    <label>明确选择模式<select value={modeKey} onChange={event=>{const value=event.currentTarget.value,pin=entries.find(row=>frameModeKey(row.mode.pin)===value)?.mode.pin;if(value==='')onChange({...form,mode:null});else if(pin)onChange({...form,mode:pin});}}><option value="">尚未选择模式</option>{form.mode&&!mode&&<option value={modeKey}>原模式 {form.mode.id} / {form.mode.version} · 不在本次目录</option>}{entries.map(row=><option key={frameModeKey(row.mode.pin)} value={frameModeKey(row.mode.pin)}>{row.label} · {row.mode.pin.version} · {row.mode.kind}</option>)}</select></label>
    {form.mode&&<p>固定模式摘要 {form.mode.digest}；切换模式只改显式选择，已有参数与补充说明保留。</p>}
    <label>画幅<input value={form.aspectRatio} maxLength={64} placeholder="明确填写或采用下方声明值" onChange={event=>change('aspectRatio',event.target.value)}/></label>
    <div className="frame-generation-size"><label>宽度<input inputMode="numeric" value={form.width} maxLength={32} onChange={event=>change('width',event.target.value)}/></label><label>高度<input inputMode="numeric" value={form.height} maxLength={32} onChange={event=>change('height',event.target.value)}/></label></div>
    <label>场景图片输入槽位<input value={form.sceneSlot} maxLength={128} onChange={event=>change('sceneSlot',event.target.value)}/></label>
    <p>完整原来源中明确声明的场景图片 {draft.context.imageInputs.length} 项；不添加画风或道具图片，不把来源连线自动当输入。</p>
    <label>补充说明（独立保留手改）<textarea rows={6} value={form.instructions} maxLength={16000} onChange={event=>change('instructions',event.target.value)}/></label>
    <div key={key}><Choices label="原模式画幅建议" values={suggestions.ratios} onChoose={index=>{const value=suggestions.ratios[index];if(value!==undefined)change('aspectRatio',value);}}/><Choices label="原模式尺寸建议" values={suggestions.sizes.map(size=>size.width+' × '+size.height)} onChoose={index=>{const value=suggestions.sizes[index];if(value)onChange({...form,width:String(value.width),height:String(value.height)});}}/><Choices label="原模式图片槽位建议" values={suggestions.slots.map(slot=>slot.name)} onChoose={index=>{const value=suggestions.slots[index];if(value)change('sceneSlot',value.name);}}/></div>
    {mode&&<details><summary>所选模式完整能力声明与证据</summary><pre>{JSON.stringify(mode,null,2)}</pre><p>这是已读目录或原文件中的能力快照，不证明当前部署、连接、媒体或生成质量可用。</p></details>}
  </fieldset><section className="frame-generation-notes" aria-label="当前草稿能力提示"><h4>当前输入需要处理什么</h4><ol>{notes.map(note=><li key={note.code} data-level={note.level}><strong>{{block:'需处理',unknown:'待确认',info:'状态'}[note.level]}</strong><p>{note.message}</p></li>)}</ol><p>能力提示仅对照所持声明，不自动修改参数；完整编译由上方明确操作，生成准备尚未接入。</p></section></>;
}
