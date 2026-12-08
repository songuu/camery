import type {ModelModeRegistry,ModeDefinition,ModePin} from '@camery/model-modes';
import type {VoiceAuditionContext} from '@camery/ir/voice-audition-context';
import {VoiceCastingPreparationError} from './voice-casting-contracts.js';

/** Shared by new preparation and immutable record decoding. Spoken text is never part of this instruction channel. */
export function compileVoiceCastingInstructions(context:VoiceAuditionContext,notes:string,mode:ModeDefinition,modes:Pick<ModelModeRegistry,'compile'>,pin:ModePin){
  const sections:Partial<Record<'identity'|'expression'|'instructions',string>>={identity:context.instructions.identity+(context.character?`\n正式角色：${context.character.name}`:''),instructions:[`语言／方言：${context.instructions.language}`,`稳定表达：${context.instructions.baselineDelivery}`,context.instructions.viewDirection?`派生说明：${context.instructions.viewDirection}`:null,context.instructions.lineDelivery?`原台词表达：${context.instructions.lineDelivery}`:null,notes.trim()?`本次指令：${notes}`:null].filter(value=>value!==null).join('\n')};
  if(context.instructions.emotion)sections.expression=`${context.instructions.emotion.label} (${context.instructions.emotion.key})：${context.instructions.emotion.direction}`;
  const recipe=mode.compiler.speech;
  if(!recipe||Object.keys(sections).some(section=>!recipe.sections.includes(section as keyof typeof sections)))throw new VoiceCastingPreparationError('UNSUPPORTED_MODE','speech recipe must preserve all supplied instruction sections');
  return modes.compile(pin,{layer:'speech',sections});
}
