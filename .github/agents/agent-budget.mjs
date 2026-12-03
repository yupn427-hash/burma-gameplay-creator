/**
 * Per-run model-call, reserved output-token and wall-clock budget.
 * Reserve before any provider request so an exhausted budget fails closed.
 */
export class AgentBudget {
  constructor({ maxCalls = 7, maxOutputTokens = 34500, maxElapsedMs = 18 * 60_000, now = () => Date.now() } = {}) {
    if (!Number.isSafeInteger(maxCalls) || maxCalls < 1) throw new Error("maxCalls must be a positive safe integer.");
    if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) throw new Error("maxOutputTokens must be a positive safe integer.");
    if (!Number.isFinite(maxElapsedMs) || maxElapsedMs < 1) throw new Error("maxElapsedMs must be positive.");
    if (typeof now !== "function") throw new Error("now must be a function.");
    this.maxCalls = maxCalls;
    this.maxOutputTokens = maxOutputTokens;
    this.maxElapsedMs = maxElapsedMs;
    this.now = now;
    this.startedAt = now();
    if (!Number.isFinite(this.startedAt)) throw new Error("now must return a finite timestamp.");
    this.calls = 0;
    this.reservedOutputTokens = 0;
  }

  reserve({ role = "agent", maxOutputTokens } = {}) {
    if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) {
      throw new Error("A positive maxOutputTokens safe-integer reservation is required.");
    }
    const currentTime = this.now();
    if (!Number.isFinite(currentTime)) {
      throw new Error("Agent run clock returned an invalid timestamp before " + role + " request; no provider call was made.");
    }
    const elapsedMs = currentTime - this.startedAt;
    if (elapsedMs < 0 || elapsedMs >= this.maxElapsedMs) {
      throw new Error("Agent run wall-clock budget exhausted before " + role + " request; no provider call was made.");
    }
    if (this.calls >= this.maxCalls) {
      throw new Error("Agent run model-call budget exhausted before " + role + " request; no provider call was made.");
    }
    if (this.reservedOutputTokens + maxOutputTokens > this.maxOutputTokens) {
      throw new Error("Agent run output-token budget exhausted before " + role + " request; no provider call was made.");
    }
    this.calls++;
    this.reservedOutputTokens += maxOutputTokens;
    return {
      role,
      call: this.calls,
      max_calls: this.maxCalls,
      reserved_output_tokens: this.reservedOutputTokens,
      max_output_tokens: this.maxOutputTokens,
      elapsed_ms: elapsedMs,
      max_elapsed_ms: this.maxElapsedMs,
      remaining_calls: this.maxCalls - this.calls,
      remaining_output_tokens: this.maxOutputTokens - this.reservedOutputTokens,
      remaining_wall_ms: Math.max(0, this.maxElapsedMs - elapsedMs),
    };
  }
}
