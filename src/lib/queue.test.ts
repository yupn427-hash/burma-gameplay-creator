import { describe, it, expect } from "vitest";
import { createInitialQueueState, importTasksToQueue, reconcileQueue, checkQueueConsistency, type QueueTask } from "./queue";

describe("Durable Queue Idempotency and Reconciliation", () => {
  it("blocks duplicate task ID insertions during import", () => {
    const initial = createInitialQueueState();
    const task1: QueueTask = { id: "task-1", type: "build", status: "pending", createdAt: Date.now() };

    const stateAfterFirstImport = importTasksToQueue(initial, [task1]);
    expect(stateAfterFirstImport.tasks).toHaveLength(1);

    const task1Dup: QueueTask = { id: "task-1", type: "build", status: "pending", createdAt: Date.now() };
    const task2: QueueTask = { id: "task-2", type: "test", status: "pending", createdAt: Date.now() };

    const stateAfterSecondImport = importTasksToQueue(stateAfterFirstImport, [task1Dup, task2]);
    expect(stateAfterSecondImport.tasks).toHaveLength(2);
    expect(stateAfterSecondImport.tasks.map(t => t.id)).toEqual(["task-1", "task-2"]);
    expect(checkQueueConsistency(stateAfterSecondImport)).toBe(true);
  });

  it("ensures repeated reconciliation runs do not corrupt queue state", () => {
    const initial = createInitialQueueState();
    const tasks: QueueTask[] = [
      { id: "r-1", type: "deploy", status: "pending", createdAt: 1000 },
      { id: "r-2", type: "lint", status: "pending", createdAt: 1001 },
    ];

    let state = reconcileQueue(initial, tasks);
    expect(state.tasks).toHaveLength(2);
    expect(checkQueueConsistency(state)).toBe(true);

    state = reconcileQueue(state, tasks);
    state = reconcileQueue(state, tasks);

    expect(state.tasks).toHaveLength(2);
    expect(state.tasks.map(t => t.id)).toEqual(["r-1", "r-2"]);
    expect(checkQueueConsistency(state)).toBe(true);
  });
});
