import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import type {ShotRevisionEdit} from '@camery/ir/shot-revision';
import type {ShotFieldForm} from './editing.js';
import type {StoryboardSelection} from './selection.js';
import type {StoryboardViewRow} from './projection.js';
import type {StoryboardEditableObject} from '../storyboard-native-pending.js';
import {add,rational,toSeconds} from '@camery/timeline';
import {ApiError} from '../api.js';

export type WorkbenchFieldContext=WorkbenchDraft['contextRef'];
const key=(pin:{id:string;version:number})=>pin.id+'/'+pin.version;
const indices=new WeakMap<StoryboardWorkbench,ReturnType<typeof buildIndex>>();
function buildIndex(p:StoryboardWorkbench){return {shots:new Map(p.rhythm.source.shots.map(row=>[key(row),row])),beats:new Map(p.beats.map(row=>[key(row),row])),lines:new Map(p.lines.map(row=>[key(row),row])),beatIds:new Map(p.beats.map(row=>[row.id,row])),scenes:new Set(p.rhythm.source.scenes.map(row=>row.id)),readIds:new Set(p.readSet.map(row=>row.id))};}
function index(p:StoryboardWorkbench){let value=indices.get(p);if(!value){value=buildIndex(p);indices.set(p,value);}return value;}
export function defaultFieldContext(p:StoryboardWorkbench):WorkbenchFieldContext{const q=p.rhythm.query;return {scope:{kind:'episode',id:q.episode.id},episode:q.episode,rendition:q.rendition,focusObjectId:null};}
export function assertFieldContext(p:StoryboardWorkbench,c:WorkbenchFieldContext){const q=p.rhythm.query,s=c.scope,i=index(p);if(key(c.episode)!==key(q.episode)||key(c.rendition)!==key(q.rendition)||s.kind==='project'&&s.id!==p.rhythm.source.projectId||s.kind==='episode'&&s.id!==q.episode.id||s.kind==='scene'&&!i.scenes.has(s.id)||c.focusObjectId!==null&&!i.readIds.has(c.focusObjectId))throw new ApiError('RANGE_CHANGED');}
export function fieldRangeAllows(p:StoryboardWorkbench,c:WorkbenchFieldContext,kind:'shot'|'beat'|'line',pin:{id:string;version:number}){const i=index(p);if(kind==='shot'){const row=i.shots.get(key(pin));return !!row&&(c.scope.kind!=='scene'||row.scene_id===c.scope.id);}if(kind==='beat'){const row=i.beats.get(key(pin));return !!row&&(c.scope.kind!=='scene'||row.scene_id===c.scope.id);}const row=i.lines.get(key(pin)),beat=row?i.beatIds.get(row.beat_id):null;return !!row&&!!beat&&(c.scope.kind!=='scene'||beat.scene_id===c.scope.id);}
/** The scope limits intent and presentation, while the original complete projection and hashes remain untouched. */
export function assertFieldRange(p:StoryboardWorkbench,c:WorkbenchFieldContext,edits:readonly ShotRevisionEdit[],form:ShotFieldForm|null,selection?:StoryboardSelection){assertFieldContext(p,c);if(edits.some(edit=>!fieldRangeAllows(p,c,'shot',edit.shot))||form&&!fieldRangeAllows(p,c,'shot',form.shot)||selection?.shot&&!fieldRangeAllows(p,c,'shot',selection.shot)||selection?.beat&&!fieldRangeAllows(p,c,'beat',selection.beat)||selection?.line&&(!fieldRangeAllows(p,c,'line',selection.line)||index(p).lines.get(key(selection.line))?.beat_id!==selection.beat?.id))throw new ApiError('RANGE_CHANGED');}
export function fieldRangeRows(rows:StoryboardViewRow[],c:WorkbenchFieldContext){return c.scope.kind==='scene'?rows.filter(row=>row.shot.scene_id===c.scope.id):rows;}
export function fieldRangeLabel(p:StoryboardWorkbench,c:WorkbenchFieldContext){return c.scope.kind==='scene'?'场次 '+(p.rhythm.source.scenes.find(scene=>scene.id===c.scope.id)?.title??c.scope.id):c.scope.kind==='project'?'项目稿 · 当前集／视频':'当前集／视频';}
export function fieldRangeEditable(p:StoryboardWorkbench,c:WorkbenchFieldContext,object:StoryboardEditableObject){const shots=new Set(p.rhythm.source.shots.filter(shot=>c.scope.kind!=='scene'||shot.scene_id===c.scope.id).map(shot=>shot.id));if(object.collection==='segments')return p.takes.some(take=>shots.has(take.shot_id)&&key(take.segment_revision_id)===key(object.value));return (object.collection==='shot_takes'||object.collection==='panels')&&shots.has(object.value.shot_id);}
export function fieldRangeDuration(rows:readonly StoryboardViewRow[]){let value=rational(0n);for(const row of rows)value=add(value,rational(BigInt(row.span.duration.numerator),BigInt(row.span.duration.denominator)));return {duration:{numerator:value.numerator.toString(),denominator:value.denominator.toString()},seconds:toSeconds(value)};}
/** A scene ID never follows a replacement implicitly. A full-episode scope follows an explicitly queried episode. */
export function refreshFieldContext(p:StoryboardWorkbench,prior?:WorkbenchFieldContext):WorkbenchFieldContext|undefined{if(!prior)return undefined;const next={...prior,scope:prior.scope.kind==='episode'?{kind:'episode' as const,id:p.rhythm.query.episode.id}:prior.scope,episode:p.rhythm.query.episode,rendition:p.rhythm.query.rendition};assertFieldContext(p,next);return next;}
