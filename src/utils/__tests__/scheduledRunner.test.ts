import { describe, it, expect } from 'vitest';
import { ScheduledRunnerManager, TaskCheckpoint } from '../scheduledRunner';

describe('ScheduledRunnerManager', () => {
  const runner = ScheduledRunnerManager.getInstance();

  it('selects the highest priority ready task correctly', () => {
    const tasks: TaskCheckpoint[] = [
      {
        taskId: 't-1',
        status: 'ready',
        progress: 10,
        checkpointData: { step: 1 },
        updatedAt: '2026-01-01T00:00:00.000Z',
        priority: 1,
      },
      {
        taskId: 't-2',
        status: 'ready',
        progress: 20,
        checkpointData: { step: 2 },
        updatedAt: '2026-01-01T00:01:00.000Z',
        priority: 10,
      },
    ];

    const next = runner.selectNextReadyTask(tasks);
    expect(next).not.toBeNull();
    expect(next?.taskId).toBe('t-2');
    expect(next?.status).toBe('running');
  });

  it('resumes successfully from a valid checkpoint', () => {
    const task: TaskCheckpoint = {
      taskId: 't-3',
      status: 'paused',
      progress: 50,
      checkpointData: { step: 3, video: 'game.mp4' },
      updatedAt: '2026-01-01T00:02:00.000Z',
      priority: 5,
    };

    const result = runner.resumeFromCheckpoint(task);
    expect(result.success).toBe(true);
    expect(result.resumedTask.status).toBe('running');
    expect(result.resumedTask.checkpointData).toEqual(task.checkpointData);
  });

  it('handles corrupted or missing checkpoint gracefully', () => {
    const invalidTask: TaskCheckpoint = {
      taskId: '',
      status: 'ready',
      progress: 0,
      checkpointData: {},
      updatedAt: '2026-01-01T00:00:00.000Z',
      priority: 1,
    };

    const result = runner.resumeFromCheckpoint(invalidTask);
    expect(result.success).toBe(false);
    expect(result.resumedTask.status).toBe('failed');
    expect(result.error).toBeDefined();
  });
});
