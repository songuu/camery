import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {AnchorAssetSchema} from './anchors.js';

const Text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const Pin=z.strictObject({id:StableId,version:z.int().positive().max(Number.MAX_SAFE_INTEGER)});
export const VoiceEmotionKeySchema=z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,63}$(?![\s\S])/);
export const VoiceEmotionSchema=z.strictObject({key:VoiceEmotionKeySchema,label:Text(64),direction:Text(1000)});
export const VoicePronunciationSchema=z.strictObject({term:Text(64),pronunciation:Text(256),context:Text(500).nullable()})
  .refine(value=>value.context===null||value.context.includes(value.term),{message:'A pronunciation context must contain its exact literal term'});
const AuthorizationRecord={recordReference:Text(2000),rightsHolder:Text(256),scope:Text(2000),signedOn:z.iso.date(),expiresOn:z.iso.date().nullable(),permitsCloning:z.boolean()};
/** A versioned human declaration, never a legal sign-off or independently verified license. */
export const VoiceAuthorizationSchema=z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('not_recorded')}),
  z.strictObject({state:z.enum(['declared','withdrawn']),...AuthorizationRecord}).refine(value=>value.expiresOn===null||value.expiresOn>=value.signedOn,{message:'Authorization expiry precedes its signing date'})
]);
export const VoiceAnchorSpecSchema=z.strictObject({kind:z.literal('voice'),character:Pin.nullable(),language:Text(64),delivery:Text(1000),
  source:z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('designed')}),z.strictObject({kind:z.literal('cloned'),referenceAudio:AnchorAssetSchema.refine(value=>value.mediaType==='audio')})]),
  emotions:z.array(VoiceEmotionSchema).max(32).refine(values=>new Set(values.map(value=>value.key)).size===values.length,{message:'Voice emotion keys must be unique within the root'}),
  dictionary:z.array(VoicePronunciationSchema).max(128).refine(values=>new Set(values.map(value=>JSON.stringify([value.term,value.context]))).size===values.length,{message:'Each exact pronunciation term/context may occur only once'}),
  authorization:VoiceAuthorizationSchema
});
export type VoiceAnchorSpec=z.infer<typeof VoiceAnchorSpecSchema>;
export type VoiceEmotion=z.infer<typeof VoiceEmotionSchema>;
export type VoicePronunciation=z.infer<typeof VoicePronunciationSchema>;
export interface VoicePronunciationMatch{start:number;end:number;term:string;pronunciation:string;context:string|null}
export interface VoicePronunciationConflict{kind:'ambiguous'|'overlapping';start:number;end:number}
export class VoicePronunciationError extends Error{
  override readonly name='VoicePronunciationError';
  constructor(readonly code:'INVALID_INPUT'|'INPUT_LIMIT',readonly context:string){super(`Voice pronunciation ${code}: ${context}`);}
}

export function voiceViewRootIssue(view:{voiceEmotion?:string|undefined},root:{kind:string;production?:{kind:string;emotions?:readonly VoiceEmotion[]|undefined}|undefined}):string|null{
  if(!view.voiceEmotion)return null;
  if(root.kind!=='voice'||root.production?.kind!=='voice')return 'A voice emotion view requires a structured voice root';
  return root.production.emotions?.some(emotion=>emotion.key===view.voiceEmotion)?null:'The emotion key is absent from the exact voice root version';
}

function occurrences(text:string,term:string):Array<{start:number;end:number}>{
  const result:Array<{start:number;end:number}>=[];let offset=0;
  while(offset<=text.length-term.length){const start=text.indexOf(term,offset);if(start<0)break;result.push({start,end:start+term.length});offset=start+1;}
  return result;
}
function containsSpan(contexts:readonly {start:number;end:number}[],span:{start:number;end:number}):boolean{
  // Equal-length occurrences are ordered by both endpoints; only the last start at/before the term can contain it.
  let left=0,right=contexts.length;while(left<right){const middle=(left+right)>>>1;if(contexts[middle]!.start<=span.start)left=middle+1;else right=middle;}
  return left>0&&contexts[left-1]!.end>=span.end;
}
/** Exact UTF-16 spans only. No replacement, normalization, SSML, provider syntax or locked-line edit. */
export function resolveVoicePronunciations(text:string,input:readonly VoicePronunciation[]){
  if(!Text(8000).safeParse(text).success)throw new VoicePronunciationError(text.length>8000?'INPUT_LIMIT':'INVALID_INPUT','complete well-formed source text, at most 8000 UTF-16 units');
  const parsed=VoiceAnchorSpecSchema.shape.dictionary.safeParse(input);if(!parsed.success)throw new VoicePronunciationError(parsed.error.issues.some(issue=>issue.code==='too_big')?'INPUT_LIMIT':'INVALID_INPUT','complete pronunciation dictionary');
  const groups=new Map<string,VoicePronunciation[]>();for(const rule of parsed.data){const values=groups.get(rule.term)??[];values.push(rule);groups.set(rule.term,values);}
  const matches:VoicePronunciationMatch[]=[],conflicts:VoicePronunciationConflict[]=[];
  function bounded(){if(matches.length+conflicts.length>8192)throw new VoicePronunciationError('INPUT_LIMIT','complete evidence exceeds the 8192-span budget');}
  for(const [term,rules] of groups){
    const contexts=new Map(rules.filter(rule=>rule.context!==null).map(rule=>[rule,occurrences(text,rule.context!)]));
    for(const span of occurrences(text,term)){
      const scoped=rules.filter(rule=>rule.context!==null&&containsSpan(contexts.get(rule)!,span));
      const applicable=scoped.length?scoped:rules.filter(rule=>rule.context===null);if(!applicable.length)continue;
      if(new Set(applicable.map(rule=>rule.pronunciation)).size!==1){conflicts.push({kind:'ambiguous',...span});bounded();continue;}
      const rule=applicable[0]!;matches.push({...span,term,pronunciation:rule.pronunciation,context:rule.context});bounded();
    }
  }
  matches.sort((a,b)=>a.start-b.start||a.end-b.end||a.term.localeCompare(b.term));
  let end=-1;
  for(const match of matches){if(match.start<end){conflicts.push({kind:'overlapping',start:match.start,end:Math.max(end,match.end)});bounded();}end=Math.max(end,match.end);}
  return {originalText:text,matches,conflicts,meaning:'literal_pronunciation_hints_only' as const};
}
