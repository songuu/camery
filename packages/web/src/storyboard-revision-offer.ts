import type {WorkbenchState} from '@camery/ir/workbench';
import type {StoryboardEditableObject,StoryboardPending} from './storyboard-native-pending.js';

/** A navigation intention. The receiver rereads the exact actual baseline before opening an editable form. */
export interface StoryboardRevisionOffer{sequence:number;scope:StoryboardPending['scope'];head:WorkbenchState;object:StoryboardEditableObject;reportDigest:string;origin?:'model_assessment'|'storyboard_workbench'}
