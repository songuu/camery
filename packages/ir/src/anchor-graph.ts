import {AnchorLibrarySchema,ANCHOR_GRAPH_LIMITS,ANCHOR_LIBRARY_BYTES,type AnchorLibrary,type AnchorScope,type AnchorKind,type MaterialPin,type AnchorNodePin} from './anchors.js';

export class AnchorLibraryError extends Error{
  override readonly name='AnchorLibraryError';
  constructor(readonly code:'INVALID_INPUT'|'INVALID_GRAPH'|'INPUT_LIMIT'|'CONFLICT'|'NOT_FOUND',readonly context:string){super(`Anchor library ${code}: ${context}`);}
}
type Node={pin:AnchorNodePin;label:string;dependencies:MaterialPin[];isCurrentHead:boolean};
export type AnchorUsage={direct:Node[];transitive:Node[];currentDirect:Node[];currentTransitive:Node[]};
export type AnchorImpact={node:Node;before:MaterialPin[];after:MaterialPin[];change:'became_stale'|'restored'|'stale_reasons_changed'};
export type AnchorHeadPreview={anchorId:string;from:number;to:number;impacts:AnchorImpact[]};
const key=(pin:AnchorNodePin)=>JSON.stringify([pin.kind,pin.id,pin.version]);
const objectKey=(pin:Pick<AnchorNodePin,'kind'|'id'>)=>JSON.stringify([pin.kind,pin.id]);
function freeze(value:unknown):void{if(value!==null&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
function fail(context:string):never{throw new AnchorLibraryError('INVALID_GRAPH',context);}

/** Local drafts only. Parent versions record history; only material pins propagate staleness. */
export class AnchorLibraryGraph{
  readonly library:AnchorLibrary;
  readonly #nodes=new Map<string,Node>();
  readonly #heads=new Map<string,number>();
  readonly #reverse=new Map<string,Set<string>>();
  readonly #closures=new Map<string,MaterialPin[]>();
  #closureSize=0;
  constructor(input:AnchorLibrary){
    const parsed=AnchorLibrarySchema.safeParse(input);
    if(!parsed.success)throw new AnchorLibraryError('INVALID_INPUT','local library shape');
    this.library=parsed.data;
    if(new TextEncoder().encode(JSON.stringify(this.library)).byteLength>ANCHOR_LIBRARY_BYTES)throw new AnchorLibraryError('INPUT_LIMIT','local library bytes');
    const ids=new Set<string>();let edgeCount=0;
    const add=(kind:AnchorNodePin['kind'],record:{id:string;label:string;currentVersion:number;versions:{version:number;parentVersion:number|null}[]},dependencies:(version:number)=>MaterialPin[])=>{
      if(ids.has(record.id))fail(`duplicate object ${record.id}`);ids.add(record.id);
      const revisions=new Set(record.versions.map(row=>row.version));
      if(revisions.size!==record.versions.length||!revisions.has(record.currentVersion)||!revisions.has(1))fail(`version directory ${record.id}`);
      this.#heads.set(objectKey({kind,id:record.id}),record.currentVersion);
      for(const row of record.versions){
        if(row.version===1?row.parentVersion!==null:row.parentVersion===null||row.parentVersion>=row.version||!revisions.has(row.parentVersion))fail(`parent version ${record.id}:${row.version}`);
        const pin={kind,id:record.id,version:row.version},refs=dependencies(row.version);
        if(new Set(refs.map(key)).size!==refs.length)fail(`duplicate material pin ${key(pin)}`);
        edgeCount+=refs.length;
        this.#nodes.set(key(pin),{pin,label:record.label,dependencies:refs,isCurrentHead:row.version===record.currentVersion});
        if(this.#nodes.size>ANCHOR_GRAPH_LIMITS.nodes||edgeCount>ANCHOR_GRAPH_LIMITS.edges)throw new AnchorLibraryError('INPUT_LIMIT','graph nodes or edges');
      }
    };
    for(const record of this.library.anchors)add('anchor',record,()=>[]);
    for(const record of this.library.derivedViews)add('derived_view',record,version=>[record.versions.find(row=>row.version===version)!.root]);
    for(const record of this.library.keyframes)add('keyframe',record,version=>record.versions.find(row=>row.version===version)!.basedOn);
    for(const record of this.library.shots)add('shot',record,version=>record.versions.find(row=>row.version===version)!.basedOn);
    const media=new Map(this.library.anchors.map(record=>[record.id,record.kind==='voice'?'audio':'image']));
    for(const record of this.library.anchors)for(const version of record.versions)if(version.asset&&version.asset.mediaType!==media.get(record.id))fail(`anchor media ${record.id}:${version.version}`);
    for(const record of this.library.derivedViews)for(const version of record.versions)if(version.asset&&version.asset.mediaType!==media.get(version.root.id))fail(`derived media ${record.id}:${version.version}`);
    for(const [nodeKey,node] of this.#nodes){
      for(const ref of node.dependencies){
        const refKey=key(ref);if(!this.#nodes.has(refKey))fail(`missing material ${refKey} used by ${nodeKey}`);
        const users=this.#reverse.get(refKey)??new Set<string>();users.add(nodeKey);this.#reverse.set(refKey,users);
      }
      freeze(node);
    }
    for(const nodeKey of this.#nodes.keys())this.#closure(nodeKey);
    freeze(this.library);
  }
  #closure(nodeKey:string):MaterialPin[]{
    const cached=this.#closures.get(nodeKey);if(cached)return cached;
    const node=this.#nodes.get(nodeKey);if(!node)throw new AnchorLibraryError('NOT_FOUND',nodeKey);
    const pins=new Map<string,MaterialPin>();
    for(const pin of node.dependencies){pins.set(key(pin),pin);for(const parent of this.#closure(key(pin)))pins.set(key(parent),parent);}
    this.#closureSize+=pins.size;if(this.#closureSize>ANCHOR_GRAPH_LIMITS.closure)throw new AnchorLibraryError('INPUT_LIMIT','material dependency closure');
    const result=[...pins.values()];freeze(result);this.#closures.set(nodeKey,result);return result;
  }
  #node(pin:AnchorNodePin):Node{const node=this.#nodes.get(key(pin));if(!node)throw new AnchorLibraryError('NOT_FOUND',key(pin));return node;}
  #stale(node:Node,override?:{id:string;version:number}):MaterialPin[]{
    return this.#closure(key(node.pin)).filter(pin=>pin.version!==(pin.kind==='anchor'&&pin.id===override?.id?override.version:this.#heads.get(objectKey(pin))));
  }
  node(pin:AnchorNodePin):Readonly<Node>{return this.#node(pin);}
  staleDependencies(pin:AnchorNodePin):MaterialPin[]{const result=this.#stale(this.#node(pin));freeze(result);return result;}
  usage(pin:AnchorNodePin):AnchorUsage{
    this.#node(pin);const direct=[...(this.#reverse.get(key(pin))??[])].map(value=>this.#nodes.get(value)!);
    const visited=new Set<string>(),queue=[key(pin)];
    for(let index=0;index<queue.length;index++)for(const user of this.#reverse.get(queue[index]!)??[])if(!visited.has(user)){visited.add(user);queue.push(user);}
    const transitive=[...visited].map(value=>this.#nodes.get(value)!),result={direct,transitive,currentDirect:direct.filter(node=>node.isCurrentHead),currentTransitive:transitive.filter(node=>node.isCurrentHead)};
    freeze(result);return result;
  }
  previewHeadSwitch(anchorId:string,expectedFrom:number,target:number):AnchorHeadPreview{
    const record=this.library.anchors.find(row=>row.id===anchorId);
    if(!record)throw new AnchorLibraryError('NOT_FOUND',anchorId);
    if(record.currentVersion!==expectedFrom||expectedFrom===target)throw new AnchorLibraryError('CONFLICT','anchor head changed or target is current');
    this.#node({kind:'anchor',id:anchorId,version:target});
    const impacts:AnchorImpact[]=[];
    for(const node of this.#nodes.values()){
      const before=this.#stale(node),after=this.#stale(node,{id:anchorId,version:target});
      const previous=new Set(before.map(key));
      if(previous.size===after.length&&after.every(pin=>previous.has(key(pin))))continue;
      impacts.push({node,before,after,change:before.length===0?'became_stale':after.length===0?'restored':'stale_reasons_changed'});
    }
    const result={anchorId,from:expectedFrom,to:target,impacts};freeze(result);return result;
  }
  switchHead(anchorId:string,expectedFrom:number,target:number):AnchorLibraryGraph{
    this.previewHeadSwitch(anchorId,expectedFrom,target);
    return new AnchorLibraryGraph({...this.library,anchors:this.library.anchors.map(row=>row.id===anchorId?{...row,currentVersion:target}:row)});
  }
  addAnchor(id:string,kind:AnchorKind,label:string,description:string):AnchorLibraryGraph{
    return new AnchorLibraryGraph({...this.library,anchors:[...this.library.anchors,{id,kind,label,currentVersion:1,versions:[{version:1,parentVersion:null,description,asset:null}]}]});
  }
  appendAnchorVersion(id:string,expectedHead:number,description:string):AnchorLibraryGraph{
    const record=this.library.anchors.find(row=>row.id===id);if(!record)throw new AnchorLibraryError('NOT_FOUND',id);
    if(record.currentVersion!==expectedHead)throw new AnchorLibraryError('CONFLICT','anchor head changed');
    const version=Math.max(...record.versions.map(row=>row.version))+1;
    return new AnchorLibraryGraph({...this.library,anchors:this.library.anchors.map(row=>row===record?{...row,versions:[...row.versions,{version,parentVersion:expectedHead,description,asset:null}]}:row)});
  }
  addDerivedView(id:string,label:string,root:{id:string;version:number},view:string):AnchorLibraryGraph{
    // Even an alternative view is authored from the root, never from a previously derived image.
    this.#node({kind:'anchor',...root});
    return new AnchorLibraryGraph({...this.library,derivedViews:[...this.library.derivedViews,{id,label,currentVersion:1,versions:[{version:1,parentVersion:null,root:{kind:'anchor',...root},view,asset:null}]}]});
  }
  addConsumer(kind:'keyframe'|'shot',id:string,label:string,description:string,basedOn:MaterialPin[]):AnchorLibraryGraph{
    if(kind==='keyframe'){
      if(basedOn.some(pin=>pin.kind==='keyframe'))throw new AnchorLibraryError('INVALID_INPUT','keyframes may only reference anchors and derived views');
      const pins=basedOn.filter((pin):pin is Extract<MaterialPin,{kind:'anchor'|'derived_view'}>=>pin.kind!=='keyframe');
      return new AnchorLibraryGraph({...this.library,keyframes:[...this.library.keyframes,{id,label,currentVersion:1,versions:[{version:1,parentVersion:null,description,asset:null,basedOn:pins}]}]});
    }
    return new AnchorLibraryGraph({...this.library,shots:[...this.library.shots,{id,label,currentVersion:1,versions:[{version:1,parentVersion:null,description,basedOn}]}]});
  }
}
export function createAnchorLibrary(scope:AnchorScope):AnchorLibraryGraph{
  return new AnchorLibraryGraph({schema:'camery.anchor-library/local-v1',authority:'local_draft',scope,anchors:[],derivedViews:[],keyframes:[],shots:[]});
}
