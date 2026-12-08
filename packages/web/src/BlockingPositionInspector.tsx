import type {BlockingLayout} from '@camery/ir/blocking-plan';
import type {BlockingContext} from '@camery/ir/blocking-context';
import {blockingHandleKey,blockingInspectorDirty,blockingPoint,type BlockingHandle,type BlockingInspectorDraft} from './blocking-editor-inspector.js';
import './blocking-editor-inspector.css';

interface Props{layout:BlockingLayout|null;context:BlockingContext;draft:BlockingInspectorDraft|null;editable:boolean;onSelect:(target:BlockingHandle|null)=>void;onField:(field:'x'|'y',value:string)=>void;onReset:()=>void;onCancel:()=>void;onApply:()=>void}
export function BlockingPositionInspector({layout,context,draft,editable,onSelect,onField,onReset,onCancel,onApply}:Props){
  const options:Array<{target:BlockingHandle;label:string}>=layout?[
    {target:{kind:'axis_from'},label:'轴线起点'},{target:{kind:'axis_to'},label:'轴线终点'},
    ...layout.performers.map(row=>({target:{kind:'performer' as const,id:row.character.id},label:`人物：${context.screenplay.characters.find(character=>character.id===row.character.id&&character.version===row.character.version)?.name??row.character.id} · ${row.character.id} / v${row.character.version}`})),
    ...layout.cameras.flatMap(row=>[{target:{kind:'camera' as const,id:row.id},label:`机位：${row.label} · ${row.id}`},{target:{kind:'aim' as const,id:row.id},label:`注视点：${row.label} · ${row.id}`}]),
  ]:[];
  const key=draft?blockingHandleKey(draft.target):'',dirty=blockingInspectorDirty(draft),point=draft?blockingPoint(draft.target,layout):undefined,stale=!!draft&&!!point&&(point.x!==draft.base.x||point.y!==draft.base.y);
  return <fieldset className="blocking-position-inspector" disabled={!editable}><legend>精确坐标 · 米</legend><p>从列表选择轴线、人物、机位或注视点，再明确应用横向与纵向坐标。图上金色描边对应所选点。</p>
    <label>要调整的位置<select value={key} disabled={!editable||dirty} onChange={event=>{const option=options.find(row=>blockingHandleKey(row.target)===event.target.value);if(event.target.value==='')onSelect(null);else if(option)onSelect(option.target);}}><option value="">明确选择</option>{draft&&!options.some(row=>blockingHandleKey(row.target)===key)&&<option value={key}>原选点（当前布局中不存在）</option>}{options.map(row=><option key={blockingHandleKey(row.target)} value={blockingHandleKey(row.target)}>{row.label}</option>)}</select></label>
    {draft&&<><p>开始输入时：横向 {draft.base.x} 米，纵向 {draft.base.y} 米。{point?` 当前布局：横向 ${point.x} 米，纵向 ${point.y} 米。`:' 当前布局中已无此点，原输入保留。'}</p>
      {dirty&&<p role="status">坐标输入尚未应用，已保留；应用或取消后可切换精确编辑对象并冻结布局。</p>}{stale&&<p role="status">图上所选点已移动，原坐标输入保留。应用会把当前点移到输入坐标，可用本地撤销回退。</p>}
      <div><label>横向 X（米）<input type="text" inputMode="decimal" value={draft.x} onChange={event=>onField('x',event.target.value)}/></label><label>纵向 Y（米）<input type="text" inputMode="decimal" value={draft.y} onChange={event=>onField('y',event.target.value)}/></label></div>
      <button type="button" disabled={!editable||!point||!layout||!dirty&&!stale} onClick={onApply}>{stale?'将原输入应用到当前点':'应用坐标'}</button><button type="button" disabled={!editable||!point} onClick={onReset}>用当前坐标重新填写</button><button type="button" onClick={onCancel}>取消坐标输入</button>
    </>}
  </fieldset>;
}
