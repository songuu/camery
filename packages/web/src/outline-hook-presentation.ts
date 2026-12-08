import type {OutlineOutput} from '@camery/script/outline/contracts';
type Episode=OutlineOutput['episodes'][number];
export const outlineOpeningNames={conflict:'冲突',mystery:'谜团',danger:'危险',identity:'身份',contrast:'反差'} satisfies Record<Episode['openingHook']['type'],string>;
export const outlineCliffhangerNames={life_or_death:'生死关头',partial_reveal:'局部揭晓',first_counterattack:'首次反击',escalation:'局势升级',identity_near:'身份将揭',choice:'艰难抉择'} satisfies Record<Episode['cliffhanger']['type'],string>;
