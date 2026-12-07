/** 审批四态（events.md §6）：pending / allow / deny / superseded；同 id 只结算一次。 */
export type Decision = 'allow' | 'deny';
export type ApprovalState = 'pending' | Decision | 'superseded';

export interface ApprovalHub {
  decided: Record<string, Decision>;
}

export function decide(hub: ApprovalHub, id: string, decision: Decision): ApprovalHub {
  if (hub.decided[id]) return hub; // 幂等：先到的结果赢
  return { decided: { ...hub.decided, [id]: decision } };
}

export function isDecided(hub: ApprovalHub, id: string): boolean {
  return hub.decided[id] !== undefined;
}