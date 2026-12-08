import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {NativeAnchorSchema,NativeAnchorViewSchema,StoryboardPackageV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {AnchorNativePreparationError} from './anchor-native-prepare.js';
import {AnchorRetainedSourcesSchema,anchorSourceKey,type AnchorSourceHistoryRecord} from './anchor-native-retention.js';
import {createAnchorNativeSources} from './anchor-native-sources.js';
import {VoiceEmotionSchema,VoicePronunciationError,resolveVoicePronunciations} from './anchor-voice.js';

const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Pin=z.strictObject({id:StableId,version:Revision});
const Text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const VOICE_AUDITION_COMMAND_BYTES=262_144;
export const VOICE_AUDITION_CONTEXT_BYTES=983_040;
export const VoiceAuditionContextCommandSchema=z.strictObject({expectedProjectId:StableId,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,
  target:Pin.extend({kind:z.enum(['root','view'])}),utterance:z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('sample'),text:Text(8000)}),z.strictObject({kind:z.literal('line'),line:Pin})]),retainedSources:AnchorRetainedSourcesSchema.optional()
}).refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=VOICE_AUDITION_COMMAND_BYTES,{message:'Complete voice context command exceeds its byte budget'});
export type VoiceAuditionContextCommand=z.infer<typeof VoiceAuditionContextCommandSchema>;
const Utterance=z.discriminatedUnion('kind',[
  VoiceAuditionContextCommandSchema.shape.utterance.options[0],
  z.strictObject({kind:z.literal('line'),line:Pin,speakerId:StableId,lineKind:z.enum(['on_screen','inner_monologue','off_screen','narration']),text:Text(8000),delivery:Text(16_384),locked:z.boolean()})
]);
const Span=z.strictObject({start:z.int().nonnegative().max(8000),end:z.int().positive().max(8000)});
export const VoiceAuditionContextSchema=z.strictObject({contractVersion:z.literal(1),projectKey:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),
  source:z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:Revision,writeVersion:Revision,readSet:z.array(Pin).max(32),retainedSources:AnchorRetainedSourcesSchema}),
  target:VoiceAuditionContextCommandSchema.shape.target,voiceRoot:NativeAnchorSchema,voiceView:NativeAnchorViewSchema.nullable(),character:Pin.extend({name:Text(262_144)}).nullable(),utterance:Utterance,
  instructions:z.strictObject({identity:Text(16_384),language:Text(64),baselineDelivery:Text(1000),viewDirection:Text(256).nullable(),emotion:VoiceEmotionSchema.nullable(),lineDelivery:Text(16_384).nullable()}),
  pronunciation:z.strictObject({originalText:Text(8000),matches:z.array(Span.extend({term:Text(64),pronunciation:Text(256),context:Text(500).nullable()})).max(8192),conflicts:z.array(Span.extend({kind:z.enum(['ambiguous','overlapping'])})).max(8192),meaning:z.literal('literal_pronunciation_hints_only')}),
  blockers:z.array(z.enum(['TTS_EXECUTOR_NOT_CONFIGURED','PRONUNCIATION_CONFLICT','VOICE_AUTHORIZATION_NOT_RECORDED','VOICE_AUTHORIZATION_WITHDRAWN','VOICE_CLONING_NOT_PERMITTED_BY_RECORD'])).min(1).max(5),
  meaning:z.literal('audition_context_only'),authorizationProof:z.literal('declaration_only'),mediaProof:z.literal('not_loaded'),generationState:z.literal('not_requested'),budgetState:z.literal('not_reserved'),nativeState:z.literal('not_changed')
});
export type VoiceAuditionContext=z.infer<typeof VoiceAuditionContextSchema>;
function fail(code:AnchorNativePreparationError['code'],context:string):never{throw new AnchorNativePreparationError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
function blockersFor(root:VoiceAuditionContext['voiceRoot'],conflicts:number):VoiceAuditionContext['blockers']{
  const result:VoiceAuditionContext['blockers']=['TTS_EXECUTOR_NOT_CONFIGURED'];if(conflicts)result.push('PRONUNCIATION_CONFLICT');
  const spec=root.production;
  if(spec?.kind==='voice'&&spec.source.kind==='cloned'){
    if(spec.authorization.state==='not_recorded')result.push('VOICE_AUTHORIZATION_NOT_RECORDED');
    else if(spec.authorization.state==='withdrawn')result.push('VOICE_AUTHORIZATION_WITHDRAWN');
    else if(!spec.authorization.permitsCloning)result.push('VOICE_CLONING_NOT_PERMITTED_BY_RECORD');
  }
  return result;
}

/** Actual native source context only. No audio decoding, TTS transport, quota, queue, SSML or text mutation. */
export function prepareVoiceAuditionContext(input:{projectKey:string;head:unknown;writeVersion:number;command:unknown;history:readonly AnchorSourceHistoryRecord[]}):VoiceAuditionContext{
  const parsedHead=StoryboardPackageV09.safeParse(input.head),parsedCommand=VoiceAuditionContextCommandSchema.safeParse(input.command);
  if(!parsedHead.success||!parsedCommand.success)fail('INVALID_INPUT','complete native voice source and command');
  const head=parsedHead.data,command=parsedCommand.data;
  if(!Revision.safeParse(input.writeVersion).success||head.project.id!==command.expectedProjectId||head.revision.number!==command.expectedSnapshotRevision||input.writeVersion!==command.expectedWriteVersion||head.revision.status!=='adopted')fail('STALE_SOURCE','adopted voice context dual versions');
  if(!validateAnchorNativePackage(head).valid)fail('INVALID_GRAPH','native voice source graph');
  const readSet=new Map<string,{id:string;version:number}>(),retainedSources=command.retainedSources??[],retained=new Set(retainedSources.map(value=>anchorSourceKey(value.pin)));
  const sources=createAnchorNativeSources({head,history:input.history,retainedSources,onCurrent:pin=>readSet.set(pin.id,pin),fail});
  const voiceView=command.target.kind==='view'?sources.view(command.target):null;
  const inherited=voiceView?retained.has(anchorSourceKey({collection:'anchor_views',id:voiceView.id,version:voiceView.version})):false;
  const voiceRoot=sources.root(voiceView?.root??command.target,inherited),spec=voiceRoot.production;
  if(voiceRoot.kind!=='voice'||spec?.kind!=='voice')fail('INVALID_INPUT','audition context requires a structured voice root');
  const keep=inherited||retained.has(anchorSourceKey({collection:'anchors',id:voiceRoot.id,version:voiceRoot.version}));
  const originalCharacter=spec.character?sources.character(spec.character,keep):null;
  let utterance:VoiceAuditionContext['utterance'];
  if(command.utterance.kind==='sample')utterance=command.utterance;
  else{
    const line=sources.line(command.utterance.line);
    if(!originalCharacter||line.speaker_id!==originalCharacter.id)fail('INVALID_INPUT','formal line speaker must match the exact voice character association');
    const parsed=Utterance.safeParse({kind:'line',line:{id:line.id,version:line.version},speakerId:line.speaker_id,lineKind:line.kind,text:line.text,delivery:line.delivery,locked:line.locked});
    if(!parsed.success)fail('INPUT_LIMIT','complete original dialogue text and delivery');utterance=parsed.data;
  }
  sources.assertUsed();
  let pronunciation:VoiceAuditionContext['pronunciation'];
  try{pronunciation=resolveVoicePronunciations(utterance.text,spec.dictionary);}catch(problem){if(!(problem instanceof VoicePronunciationError))throw problem;fail(problem.code,'complete audition pronunciation evidence');}
  const emotion=voiceView?.voiceEmotion?spec.emotions.find(value=>value.key===voiceView.voiceEmotion)??null:null;
  if(voiceView?.voiceEmotion&&!emotion)fail('INVALID_GRAPH','emotion absent from the exact voice root version');
  const result=VoiceAuditionContextSchema.safeParse({contractVersion:1,projectKey:input.projectKey,source:{projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:input.writeVersion,readSet:[...readSet.values()].toSorted((a,b)=>a.id.localeCompare(b.id)),retainedSources},target:command.target,voiceRoot,voiceView,character:originalCharacter?{id:originalCharacter.id,version:originalCharacter.version,name:originalCharacter.name}:null,utterance,
    instructions:{identity:voiceRoot.description,language:spec.language,baselineDelivery:spec.delivery,viewDirection:voiceView?.view??null,emotion,lineDelivery:utterance.kind==='line'?utterance.delivery:null},pronunciation,blockers:blockersFor(voiceRoot,pronunciation.conflicts.length),
    meaning:'audition_context_only',authorizationProof:'declaration_only',mediaProof:'not_loaded',generationState:'not_requested',budgetState:'not_reserved',nativeState:'not_changed'});
  if(!result.success)fail('INPUT_LIMIT','complete voice context text and response shape');
  if(new TextEncoder().encode(JSON.stringify(result.data)).byteLength>VOICE_AUDITION_CONTEXT_BYTES-2048)fail('INPUT_LIMIT','complete voice context response byte budget');
  freeze(result.data);return result.data;
}

/** Response-to-command binding only; this cannot independently certify source history, audio or rights. */
export function voiceAuditionContextMatches(command:VoiceAuditionContextCommand,value:VoiceAuditionContext):boolean{
  const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
  const spec=value.voiceRoot.production;
  if(value.source.projectId!==command.expectedProjectId||value.source.snapshotRevision!==command.expectedSnapshotRevision||value.source.writeVersion!==command.expectedWriteVersion||value.target.kind!==command.target.kind||!same(value.target,command.target)||value.voiceRoot.kind!=='voice'||spec?.kind!=='voice')return false;
  if(command.target.kind==='root'?value.voiceView!==null||!same(value.voiceRoot,command.target):!value.voiceView||!same(value.voiceView,command.target)||!same(value.voiceView.root,value.voiceRoot))return false;
  if(spec.character?!value.character||!same(spec.character,value.character):value.character!==null)return false;
  if(command.utterance.kind==='sample'?value.utterance.kind!=='sample'||value.utterance.text!==command.utterance.text:value.utterance.kind!=='line'||!same(command.utterance.line,value.utterance.line)||value.utterance.speakerId!==value.character?.id)return false;
  const emotion=value.voiceView?.voiceEmotion?spec.emotions.find(row=>row.key===value.voiceView!.voiceEmotion)??null:null;
  if(value.voiceView?.sceneOrientation||value.voiceView?.voiceEmotion&&!emotion||value.instructions.identity!==value.voiceRoot.description||value.instructions.language!==spec.language||value.instructions.baselineDelivery!==spec.delivery||value.instructions.viewDirection!==(value.voiceView?.view??null)||JSON.stringify(value.instructions.emotion)!==JSON.stringify(emotion)||value.instructions.lineDelivery!==(value.utterance.kind==='line'?value.utterance.delivery:null))return false;
  if(new Set(value.source.readSet.map(pin=>pin.id)).size!==value.source.readSet.length||JSON.stringify(value.source.retainedSources)!==JSON.stringify(command.retainedSources??[]))return false;
  let expected:ReturnType<typeof resolveVoicePronunciations>;try{expected=resolveVoicePronunciations(value.utterance.text,spec.dictionary);}catch{return false;}
  return value.pronunciation.originalText===expected.originalText&&value.pronunciation.matches.length===expected.matches.length&&value.pronunciation.conflicts.length===expected.conflicts.length&&
    value.pronunciation.matches.every((match,index)=>{const row=expected.matches[index]!;return match.start===row.start&&match.end===row.end&&match.term===row.term&&match.pronunciation===row.pronunciation&&match.context===row.context;})&&
    value.pronunciation.conflicts.every((conflict,index)=>{const row=expected.conflicts[index]!;return conflict.start===row.start&&conflict.end===row.end&&conflict.kind===row.kind;})&&JSON.stringify(value.blockers)===JSON.stringify(blockersFor(value.voiceRoot,value.pronunciation.conflicts.length));
}
