import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {FrameGenerationDraft} from './draft.js';

const labels={aspectRatio:'画幅',width:'宽度原输入',height:'高度原输入',sceneSlot:'场景图片槽位',instructions:'追加说明'};
const sectionLabels={appearance:'场景、道具与身份文字',camera:'机位与场景方向文字',dramaticLighting:'戏剧光线文字',style:'分层画风文字'};
const pin=(value:{id:string;version:number}|null)=>value?value.id+' / v'+value.version:'未指定';
function display(value:unknown){return typeof value==='string'?(value===''?'（空）':value):value===null?'未指定':JSON.stringify(value,null,2);}
export function FrameCompilationComparison({original,current}:{original:FrameGenerationDraft;current:FrameGenerationDraft}){
  const rows=[{name:'模式完整 pin',before:original.form.mode,after:current.form.mode},{name:'部署目录摘要',before:original.catalog?.deploymentDigest??null,after:current.catalog?.deploymentDigest??null},...Object.entries(labels).map(([key,name])=>({name,before:original.form[key as keyof typeof labels],after:current.form[key as keyof typeof labels]}))],context=original.context;
  return <section className="frame-compilation-comparison" aria-label="原编译条件与当前参数"><h4>原编译条件与当前编辑</h4><p>按完整原值比较；修改当前参数不会改写下方原编译文本。这里没有自动采用旧参数、切换模式或重新编译。</p>
    <div className="frame-compilation-comparison__table"><table><thead><tr><th scope="col">条件</th><th scope="col">原编译输入</th><th scope="col">当前原稿输入</th><th scope="col">变化</th></tr></thead><tbody>{rows.map(row=><tr key={row.name}><th scope="row">{row.name}</th><td><pre>{display(row.before)}</pre></td><td><pre>{display(row.after)}</pre></td><td>{jsonEqual(row.before,row.after)?'相同':'已改变'}</td></tr>)}</tbody></table></div>
    <details><summary>原编译实际固定的对象来源</summary><dl><dt>原镜头</dt><dd>{pin(context.shot)}</dd><dt>导演阐述</dt><dd>{pin(context.director)}</dd><dt>站位／机位方案</dt><dd>{pin(context.plan)} · 机位 {context.shot.camera_placement_id??'未指定'}</dd><dt>场景根／派生视图</dt><dd>{pin(context.sceneRoot)} · {pin(context.sceneView)}</dd><dt>文字画风根</dt><dd>{pin(context.styleRoot)}</dd><dt>明确文字道具根</dt><dd>{context.propRoots.length?context.propRoots.map(row=>pin(row)).join(' / '):'没有指定'}</dd></dl><p>原上下文 SHA {context.digest} · 实际消费读集 {context.source.readSet.length} 项。原编译和当前原稿仍须属于同一完整来源；这些文字根不会自动成为图片输入。</p></details>
    <details><summary>原完整来源的分层文字</summary>{Object.entries(sectionLabels).map(([key,title])=><section key={key}><h5>{title}</h5><pre>{display(context.sections[key as keyof typeof sectionLabels])}</pre></section>)}<p>这里展示来源文字；实际编译器文本以上方完整结果为准，未加载媒体或执行模型。</p></details>
  </section>;
}
