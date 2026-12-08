import type {ContinuityEvent} from '@camery/ir';
export const continuityOperationNames:Record<ContinuityEvent['op'],string>={assert_fact:'声明事实／规则／时间线',retire_fact:'退役事实',learn:'角色获知',use_fact:'角色使用事实',set_character:'角色状态',plant:'埋设伏笔',payoff:'回收伏笔'};
