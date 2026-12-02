export interface TaskCheckpoint {
  taskId: string;
  status: 'ready' | 'running' | 'paused' | 'completed' | 'failed';
  progress: number;
  checkpointData: Record<string, unknown>;
  updatedAt: string;
  priority: number;
}

export class ScheduledRunnerManager {
  private static instance: ScheduledRunnerManager;

  private constructor() {}

  public static getInstance(): ScheduledRunnerManager {
    if (!ScheduledRunnerManager.instance) {
      ScheduledRunnerManager.instance = new ScheduledRunnerManager();
    }
    return ScheduledRunnerManager.instance;
  }

  public selectNextReadyTask(tasks: TaskCheckpoint[]): TaskCheckpoint | null {
    const readyTasks = tasks.filter((t) => t.status === 'ready' || t.status === 'paused');
    if (readyTasks.length === 0) return null;

    // Sort by priority desc, then by updatedAt asc (FIFO for same priority)
    readyTasks.sort((a, b) => {
      if (b.priority !== a.priority) {
        return b.priority - a.priority;
      }
      return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
    });

    const selected = readyTasks[0];
    if (!selected) return null;
    return {
      ...selected,
      status: 'running',
      updatedAt: new Date().toISOString(),
    };
  }

  public resumeFromCheckpoint(task: TaskCheckpoint): { success: boolean; resumedTask: TaskCheckpoint; error?: string } {
    try {
      if (!task.taskId || !task.checkpointData) {
        return {
          success: false,
          resumedTask: { ...task, status: 'failed', updatedAt: new Date().toISOString() },
          error: 'Invalid checkpoint data or missing task ID',
        };
      }

      const resumed: TaskCheckpoint = {
        ...task,
        status: 'running',
        updatedAt: new Date().toISOString(),
      };

      return {
        success: true,
        resumedTask: resumed,
      };
    } catch (e) {
      return {
        success: false,
        resumedTask: { ...task, status: 'failed', updatedAt: new Date().toISOString() },
        error: e instanceof Error ? e.message : 'Unknown checkpoint resumption error',
      };
    }
  }
}
