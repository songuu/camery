import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';

export const ANCHOR_LIBRARY_BYTES=8_388_608;
export const ANCHOR_GRAPH_LIMITS={nodes:20_000,edges:100_000,closure:250_000} as const;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const Label=z.string().min(1).max(256).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const Description=z.string().max(16_384).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const ScopeKey=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/);
export const AnchorScopeSchema=z.strictObject({tenantId:ScopeKey,projectKey:ScopeKey});
export const AnchorKindSchema=z.enum(['character','set','prop','style','voice','host']);
export const AnchorAssetSchema=z.strictObject({assetId:StableId,assetVersion:Revision,sha256:z.string().regex(/^[a-f0-9]{64}$/),mediaType:z.enum(['image','audio'])});
export const AnchorPinSchema=z.strictObject({kind:z.literal('anchor'),id:StableId,version:Revision});
export const DerivedViewPinSchema=z.strictObject({kind:z.literal('derived_view'),id:StableId,version:Revision});
export const KeyframePinSchema=z.strictObject({kind:z.literal('keyframe'),id:StableId,version:Revision});
export const MaterialPinSchema=z.discriminatedUnion('kind',[AnchorPinSchema,DerivedViewPinSchema,KeyframePinSchema]);
const Lineage={version:Revision,parentVersion:Revision.nullable()};
const ImageAsset=AnchorAssetSchema.refine(value=>value.mediaType==='image');
const AnchorVersion=z.strictObject({...Lineage,description:Description,asset:AnchorAssetSchema.nullable()}).refine(value=>value.asset!==null||value.description.trim().length>0);
const DerivedVersion=z.strictObject({...Lineage,root:AnchorPinSchema,view:Label,asset:AnchorAssetSchema.nullable()});
const KeyframeVersion=z.strictObject({...Lineage,description:Description,asset:ImageAsset.nullable(),basedOn:z.array(z.discriminatedUnion('kind',[AnchorPinSchema,DerivedViewPinSchema])).max(64)});
const ShotVersion=z.strictObject({...Lineage,description:Description,basedOn:z.array(MaterialPinSchema).max(64)});
const Identity={id:StableId,label:Label,currentVersion:Revision};
export const AnchorLibrarySchema=z.strictObject({
  schema:z.literal('camery.anchor-library/local-v1'),authority:z.literal('local_draft'),scope:AnchorScopeSchema,
  anchors:z.array(z.strictObject({...Identity,kind:AnchorKindSchema,versions:z.array(AnchorVersion).min(1).max(256)})).max(5_000),
  derivedViews:z.array(z.strictObject({...Identity,versions:z.array(DerivedVersion).min(1).max(256)})).max(5_000),
  keyframes:z.array(z.strictObject({...Identity,versions:z.array(KeyframeVersion).min(1).max(256)})).max(5_000),
  shots:z.array(z.strictObject({...Identity,versions:z.array(ShotVersion).min(1).max(256)})).max(5_000)
});
export type AnchorLibrary=z.infer<typeof AnchorLibrarySchema>;
export type AnchorScope=z.infer<typeof AnchorScopeSchema>;
export type AnchorKind=z.infer<typeof AnchorKindSchema>;
export type AnchorAsset=z.infer<typeof AnchorAssetSchema>;
export type MaterialPin=z.infer<typeof MaterialPinSchema>;
export type AnchorPin=z.infer<typeof AnchorPinSchema>;
export type AnchorNodePin={kind:MaterialPin['kind']|'shot';id:string;version:number};
