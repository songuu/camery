import {EditableCollection,StoryboardPackage,validatePackage} from '@camery/ir';
import {VersioningError} from './errors';
import {jsonSignature,objects} from './objects';
import type {VersionDifference} from './compare';

export interface VersionDifferencePosition{collection:string;id:string}
export interface VersionComparisonPageOptions{after?:VersionDifferencePosition;limit?:number}
export interface VersionComparisonPage{differences:VersionDifference[];total:number;next:VersionDifferencePosition|null}

function snapshot(input:StoryboardPackage,where:string):StoryboardPackage{
  jsonSignature(input);const parsed=StoryboardPackage.safeParse(input);
  if(!parsed.success||!validatePackage(parsed.data).valid)throw new VersioningError('INVALID_SNAPSHOT',where,'Comparison requires a valid version snapshot');
  return parsed.data;
}

function data(input:unknown,fields:readonly string[],code:string,where:string):Record<string,unknown>{
  try{
    if(input===null||typeof input!=='object'||Array.isArray(input))throw new Error();
    const prototype:unknown=Object.getPrototypeOf(input);if(prototype!==null&&prototype!==Object.prototype)throw new Error();
    const descriptors=Object.getOwnPropertyDescriptors(input),result:Record<string,unknown>={};
    for(const key of Reflect.ownKeys(descriptors)){if(typeof key!=='string'||!fields.includes(key))throw new Error();const field=descriptors[key]!;if(!field.enumerable||!('value' in field))throw new Error();result[key]=field.value;}
    return result;
  }catch{throw new VersioningError(code,where,'Comparison paging requires explicit bounded data');}
}
function options(input:VersionComparisonPageOptions):{limit:number;after:VersionDifferencePosition|null}{
  const value=data(input,['limit','after'],'COMPARE_PAGE','/page'),limit=value['limit']===undefined?100:value['limit'];
  if(typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>200)throw new VersioningError('COMPARE_PAGE','/page/limit','Comparison pages require an integer limit from 1 to 200');
  let after:VersionDifferencePosition|null=null;
  if(value['after']!==undefined){const position=data(value['after'],['collection','id'],'COMPARE_CURSOR','/page/after');if(typeof position['collection']!=='string'||typeof position['id']!=='string'||!position['collection']||!position['id'])throw new VersioningError('COMPARE_CURSOR','/page/after','A comparison cursor must name a changed collection and identity');after={collection:position['collection'],id:position['id']};}
  return {limit,after};
}

interface Row{collection:string;id:string;value:Record<string,unknown>}
function rows(pkg:StoryboardPackage):Map<string,Row>{
  const result=new Map<string,Row>();for(const [id,row] of objects(pkg))result.set(row.collection+'/'+id,{collection:row.collection,id,value:row.value});
  result.set('projects/'+pkg.project.id,{collection:'projects',id:pkg.project.id,value:pkg.project});
  const collections=new Set<string>([...EditableCollection.options,'locks']);
  // Lineage and every other non-object field belong to a real comparison row, rather than disappearing into revision metadata.
  const metadata=Object.fromEntries(Object.entries(pkg).filter(([field])=>field!=='revision'&&field!=='project'&&!collections.has(field)));
  result.set('package_metadata/'+pkg.package_id,{collection:'package_metadata',id:pkg.package_id,value:metadata});return result;
}

/** Complete comparison totals with page-only value cloning. Snapshot validation retains native schema and reference rules. */
export function compareVersionSnapshotPage(before:StoryboardPackage,after:StoryboardPackage,input:VersionComparisonPageOptions={}):VersionComparisonPage{
  const page=options(input),left=snapshot(before,'/before'),right=snapshot(after,'/after');
  if(left.project.id!==right.project.id||left.package_id!==right.package_id)throw new VersioningError('COMPARE_IDENTITY','/after','Comparison requires the same project and package');
  if(left.schema_version!==right.schema_version)throw new VersioningError('COMPARE_SCHEMA','/after/schema_version','Cross-schema comparison requires a dedicated adapter');
  const oldRows=rows(left),newRows=rows(right),differences:VersionDifference[]=[];let total=0,cursorFound=page.after===null,more=false;
  for(const key of [...new Set([...oldRows.keys(),...newRows.keys()])].sort()){
    const old=oldRows.get(key),current=newRows.get(key);if(old&&current&&jsonSignature(old.value)===jsonSignature(current.value))continue;
    const row=(current??old)!;total++;
    if(!cursorFound){if(page.after!.collection===row.collection&&page.after!.id===row.id)cursorFound=true;continue;}
    if(differences.length===page.limit){more=true;continue;}
    differences.push({collection:row.collection,id:row.id,kind:old?(current?'replace':'remove'):'add',before:old?structuredClone(old.value):null,after:current?structuredClone(current.value):null});
  }
  if(!cursorFound)throw new VersioningError('COMPARE_CURSOR','/page/after','A comparison cursor must name an actual difference in these snapshots');
  const last=differences.at(-1);return {differences,total,next:more?{collection:last!.collection,id:last!.id}:null};
}
