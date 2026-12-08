import {MethodRegistry,type MethodPack} from '@camery/methods';
import {ShotCardSchema,ShotCardPackPinSchema,ShotCardSearchQuerySchema,ShotCardSearchPageSchema,shotCardIntentLabels,SHOT_CARD_PAGE_BYTES,type ShotCard,type ShotCardSearchQuery} from '@camery/ir/shot-cards';
import {captureProjectCommand} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';

const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().trim();
function termsFor(query:string):string[]{
  const text=normalize(query);if(text.length>1024)throw new ProjectApplicationError('INPUT_LIMIT','shot card normalized query');const terms=new Set<string>();
  for(const token of text.match(/[\p{L}\p{N}]+/gu)??[]){terms.add(token);for(const run of token.match(/\p{Script=Han}+/gu)??[]){const characters=Array.from(run);for(let index=0;index<characters.length-1;index++)terms.add(characters[index]!+characters[index+1]!);}}
  if(terms.size>256)throw new ProjectApplicationError('INPUT_LIMIT','complete shot card query terms');return [...terms];
}
/** Trusted installed release, frozen by the existing method registry. Searching never calls a model or rewrites a shot. */
export class ShotCardCatalog{
  private readonly cards:readonly ShotCard[];
  readonly pin:ReturnType<typeof ShotCardPackPinSchema.parse>;
  constructor(pack:MethodPack){
    const methods=new MethodRegistry(),pin=methods.register(pack),release=methods.resolve(pin);
    if(release.manifest.id!=='shot-cards'||release.manifest.stage!=='storyboard'||release.manifest.modelTier!=='deterministic'||release.manifest.tool!=='shot-cards.search'||release.manifest.provenance.kind!=='original'||release.manifest.provenance.sources.length!==0||release.cards.length<40)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','installed original shot card release');
    const cards=release.cards.map(card=>ShotCardSchema.parse(card));if(new Set(cards.map(card=>card.id)).size!==cards.length)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','unique installed shot card identities');
    // Whole installed card bodies are bounded, not truncated to make search responses fit.
    if(Buffer.byteLength(JSON.stringify(cards))>SHOT_CARD_PAGE_BYTES-16384)throw new ProjectApplicationError('INPUT_LIMIT','complete installed shot cards');
    this.cards=cards.map(card=>freeze(card));this.pin=Object.freeze(ShotCardPackPinSchema.parse(pin));Object.freeze(this.cards);Object.freeze(this);
  }
  search(projectKey:string,input:ShotCardSearchQuery){
    const query=ShotCardSearchQuerySchema.parse(input),pin=this.pin;if(query.pack&&(query.pack.version!==pin.version||query.pack.digest!==pin.digest||query.pack.id!==pin.id))throw new ProjectApplicationError('CONFLICT','original shot card release is no longer installed');
    const terms=termsFor(query.query),phrase=normalize(query.query),ranked=this.cards.filter(card=>(query.intent===null||card.shot.intents.includes(query.intent))&&(query.family===null||card.shot.family===query.family)).map(card=>{
      const title=normalize(card.title),keywords=normalize(card.shot.keywords.join(' ')),intents=normalize(card.shot.intents.map(intent=>shotCardIntentLabels[intent]).join(' ')),summary=normalize(card.text+' '+card.shot.whenToUse),detail=normalize([...card.shot.steps,...card.shot.watchFor].join(' '));let score=0;
      const matchedTerms=terms.filter(term=>{const points=(title.includes(term)?8:0)+(keywords.includes(term)?6:0)+(intents.includes(term)?8:0)+(summary.includes(term)?2:0)+(detail.includes(term)?1:0);score+=points;return points>0;});
      if(phrase&&title===phrase)score+=60;else if(phrase&&title.includes(phrase))score+=20;return {card,score,matchedTerms};
    }).filter(row=>phrase.length===0||terms.length>0&&row.score>0).toSorted((a,b)=>b.score-a.score||(a.card.id<b.card.id?-1:a.card.id>b.card.id?1:0));
    if(query.offset>ranked.length)throw new ProjectApplicationError('INVALID_INPUT','shot card result offset');const items=ranked.slice(query.offset,query.offset+query.limit),end=query.offset+items.length;
    return captureProjectCommand(ShotCardSearchPageSchema,{contractVersion:1,projectKey,query,pack:pin,totalCards:this.cards.length,matchedCount:ranked.length,nextOffset:end<ranked.length?end:null,items,provenance:'original',meaning:'shot_method_advice_only',qualityProof:'not_evaluated'},'complete shot card search page',SHOT_CARD_PAGE_BYTES-512);
  }
  resolve(pack:ReturnType<typeof ShotCardPackPinSchema.parse>,cardId:string):ShotCard{
    if(pack.id!==this.pin.id||pack.version!==this.pin.version||pack.digest!==this.pin.digest)throw new ProjectApplicationError('CONFLICT','exact original shot card release is not installed');const card=this.cards.find(row=>row.id===cardId);if(!card)throw new ProjectApplicationError('NOT_FOUND','exact installed shot card');
    return captureProjectCommand(ShotCardSchema,card,'complete installed shot card',131072);
  }
}
function freeze<T>(value:T):T{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
