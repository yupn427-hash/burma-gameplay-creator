export interface QueueTask {
  id: string;
  type: string;
  payload?: unknown;
  status: "pending" | "processing" | "completed" | "failed";
  createdAt: number;
}

export interface QueueState {
  tasks: QueueTask[];
}

export function createInitialQueueState(): QueueState {
  return { tasks: [] };
}

export function importTasksToQueue(currentState: QueueState, importedTasks: QueueTask[]): QueueState {
  const existingIds = new Set(currentState.tasks.map((t) => t.id));
  const newTasks = importedTasks.filter((task) => !existingIds.has(task.id));

  const seenIds = new Set<string>();
  const uniqueImportedTasks = newTasks.filter((task) => {
    if (seenIds.has(task.id)) return false;
    seenIds.add(task.id);
    return true;
  });

  return {
    ...currentState,
    tasks: [...currentState.tasks, ...uniqueImportedTasks],
  };
}

export function reconcileQueue(currentState: QueueState, reconciledTasks: QueueTask[]): QueueState {
  return importTasksToQueue(currentState, reconciledTasks);
}

export function checkQueueConsistency(state: QueueState): boolean {
  const ids = new Set<string>();
  for (const task of state.tasks) {
    if (!task.id || ids.has(task.id)) {
      return false;
    }
    ids.add(task.id);
  }
  return true;
}
