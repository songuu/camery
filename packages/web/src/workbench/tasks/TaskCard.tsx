import type {GenerationJob} from '@camery/ir/integration-generation';

export function TaskCard({value,selected,disabled,onRead}:{value:GenerationJob;selected:boolean;disabled:boolean;onRead:()=>void}){
  return <article className="generation-task-card" data-selected={selected}><header><span>SUBMISSION / 原提交记录</span><time dateTime={value.createdAt}>{value.createdAt}</time></header><h4>{value.generationId}</h4><p>原准备 {value.preparationId}</p><p>执行任务 {value.plannedTaskId}</p><p>{value.boundTaskId?'原任务已绑定执行账本':'执行绑定尚未记录'}；当前执行与费用状态请读取详情。</p><button type="button" disabled={disabled} onClick={onRead}>{selected?'重新读取此任务快照':'读取此任务快照'}</button></article>;
}
