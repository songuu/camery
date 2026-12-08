import {z} from 'zod';
import * as v08 from './legacy/v08-schema.js';
import {NativeShotTakeSchema} from './shot-take.js';
import {ANCHOR_NATIVE_SCHEMA_VERSION,AnchorNativeEditableCollection,StoryboardPackageV09,ChangeSetV09,ChangeOpV09} from './anchor-native-schema.js';
export * from './legacy/v08-schema.js';
export * from './anchor-native-schema.js';
export const SCHEMA_VERSION=ANCHOR_NATIVE_SCHEMA_VERSION;
export const ShotTake=NativeShotTakeSchema;
export type ShotTake=z.infer<typeof ShotTake>;
export const StoryboardPackage=z.discriminatedUnion('schema_version',[v08.StoryboardPackageV05,v08.StoryboardPackageV06,v08.StoryboardPackageV07,v08.StoryboardPackageV08,StoryboardPackageV09]);
export type StoryboardPackage=z.infer<typeof StoryboardPackage>;
export const EditableCollection=AnchorNativeEditableCollection;
export type EditableCollection=z.infer<typeof EditableCollection>;
export const UpgradeSchemaOp=z.strictObject({op_id:v08.StableId,op:z.literal('upgrade_schema'),
  from:z.enum([v08.LEGACY_SCHEMA_VERSION,v08.DEVELOPMENT_SCHEMA_VERSION,v08.OUTLINE_SCHEMA_VERSION,v08.CONTINUITY_SCHEMA_VERSION]),
  to:z.enum([v08.DEVELOPMENT_SCHEMA_VERSION,v08.OUTLINE_SCHEMA_VERSION,v08.CONTINUITY_SCHEMA_VERSION,SCHEMA_VERSION])
}).refine(op=>op.to===(op.from===v08.LEGACY_SCHEMA_VERSION?v08.DEVELOPMENT_SCHEMA_VERSION:op.from===v08.DEVELOPMENT_SCHEMA_VERSION?v08.OUTLINE_SCHEMA_VERSION:op.from===v08.OUTLINE_SCHEMA_VERSION?v08.CONTINUITY_SCHEMA_VERSION:SCHEMA_VERSION),{message:'Only adjacent schema upgrades are supported'});
const operations=ChangeOpV09.options;
export const ChangeOp=z.discriminatedUnion('op',[operations[0],operations[1],operations[2],operations[3],operations[4],operations[5],operations[6],operations[7],operations[8],operations[9],UpgradeSchemaOp]);
export type ChangeOp=z.infer<typeof ChangeOp>;
export const ChangeSet=z.discriminatedUnion('schema_version',[v08.ChangeSetV05,v08.ChangeSetV06,v08.ChangeSetV07,v08.ChangeSetV08,ChangeSetV09]);
export type ChangeSet=z.infer<typeof ChangeSet>;
export const ContinuityStoryboardPackage=z.discriminatedUnion('schema_version',[v08.StoryboardPackageV08,StoryboardPackageV09]);
export type ContinuityStoryboardPackage=z.infer<typeof ContinuityStoryboardPackage>;
export const ContinuityChangeSet=z.discriminatedUnion('schema_version',[v08.ChangeSetV08,ChangeSetV09]);
export type ContinuityChangeSet=z.infer<typeof ContinuityChangeSet>;
export function toJsonSchema():Record<string,unknown>{return z.toJSONSchema(StoryboardPackage);}
export function toChangeSetJsonSchema():Record<string,unknown>{return z.toJSONSchema(ChangeSet);}
