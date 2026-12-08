import {AppearanceRecognitionContextSchema,AppearanceRecognitionOutputSchema,AppearanceRecognitionError,type AppearanceRecognitionContext,type AppearanceRecognitionOutput} from './appearance-recognition.js';

function fail(code:AppearanceRecognitionError['code'],context:string):never{throw new AppearanceRecognitionError(code,context);}
function splitPair(text:string,index:number){return index>0&&index<text.length&&text.charCodeAt(index-1)>=0xD800&&text.charCodeAt(index-1)<=0xDBFF&&text.charCodeAt(index)>=0xDC00&&text.charCodeAt(index)<=0xDFFF;}
/** Literal source evidence and complete selected coverage; this cannot establish semantic accuracy or human approval. */
export function matchAppearanceRecognitionEvidence(contextInput:AppearanceRecognitionContext,contextDigest:string,input:unknown):AppearanceRecognitionOutput{
  const checked=AppearanceRecognitionContextSchema.safeParse(contextInput),parsed=AppearanceRecognitionOutputSchema.safeParse(input);if(!checked.success||!parsed.success)fail('INVALID_INPUT','recognition context or output');const context=checked.data,output=parsed.data;
  if(output.contextDigest!==contextDigest)fail('CONFLICT','original context digest');
  const scenes=new Map(context.scenes.map((scene,index)=>[scene.id,index])),blocks=new Map(context.blocks.map(block=>[block.id,block]));if(scenes.size!==context.scenes.length||blocks.size!==context.blocks.length)fail('INVALID_INPUT','unique source blocks and scenes');
  const observations=new Map<string,AppearanceRecognitionOutput['observations'][number]>();let previousScene=-1;
  for(const row of output.observations){
    const scene=scenes.get(row.sceneId);if(scene===undefined||scene<previousScene||row.characterId!==context.character.id||observations.has(row.id)||new Set(row.facets).size!==row.facets.length)fail('INVALID_EVIDENCE','observation identity and chronological target');previousScene=scene;observations.set(row.id,row);
    if(row.kind==='initial_description'&&(row.before!==null||row.after===null)||row.kind!=='ambiguous'&&row.after===null)fail('INVALID_EVIDENCE','explicit appearance proposal state');
    let currentEvidence=false;const seen=new Set<string>();
    for(const evidence of row.evidence){
      const block=blocks.get(evidence.blockId),key=`${evidence.blockId}:${evidence.start}:${evidence.end}`;
      if(!block||seen.has(key)||!scenes.has(block.sceneId)||scenes.get(block.sceneId)! > scene||evidence.start>=evidence.end||evidence.end>block.text.length||splitPair(block.text,evidence.start)||splitPair(block.text,evidence.end)||block.text.slice(evidence.start,evidence.end)!==evidence.quote)fail('INVALID_EVIDENCE','exact original text span');
      seen.add(key);if(block.sceneId===row.sceneId)currentEvidence=true;
    }
    if(!currentEvidence)fail('INVALID_EVIDENCE','observation requires evidence in its own scene');
  }
  if(output.coverage.length!==context.scenes.length)fail('INCOMPLETE','full selected scene coverage');const covered=new Set<string>();
  for(const [index,row]of output.coverage.entries()){
    if(row.sceneId!==context.scenes[index]!.id||new Set(row.observationIds).size!==row.observationIds.length||row.status==='no_explicit_change_found'&&row.observationIds.length!==0||row.status==='observations_proposed'&&row.observationIds.length===0)fail('INCOMPLETE','ordered coverage declaration');
    for(const id of row.observationIds){const observation=observations.get(id);if(!observation||observation.sceneId!==row.sceneId||covered.has(id))fail('INVALID_EVIDENCE','coverage observation binding');covered.add(id);}
  }
  if(covered.size!==observations.size)fail('INCOMPLETE','unreported observations');return output;
}
