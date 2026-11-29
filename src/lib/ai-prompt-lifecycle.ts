export type PromptFailureAction =
  | { type: "increment"; failureCount: number }
  | { type: "rollback"; previousVersionId: string; failureCount: 0 }
  | { type: "disable"; failureCount: 0 };

/** Require two consecutive failures before rolling back an active prompt overlay. */
export function resolvePromptFailureAction(
  currentFailureCount: number,
  previousVersionId: string | null,
): PromptFailureAction {
  const failures = (Number.isFinite(currentFailureCount) ? Math.max(0, Math.floor(currentFailureCount)) : 0) + 1;
  if (failures < 2) return { type: "increment", failureCount: failures };
  if (previousVersionId) return { type: "rollback", previousVersionId, failureCount: 0 };
  return { type: "disable", failureCount: 0 };
}
