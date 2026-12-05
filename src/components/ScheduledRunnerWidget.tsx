import React, { useState } from 'react';
import { ScheduledRunnerManager, TaskCheckpoint } from '../utils/scheduledRunner';
import { Play, RotateCcw, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';

export const ScheduledRunnerWidget: React.FC = () => {
  const [tasks, setTasks] = useState<TaskCheckpoint[]>([
    {
      taskId: 'task-001',
      status: 'ready',
      progress: 45,
      checkpointData: { currentStep: 'highlight-extraction', videoId: 'vid-123' },
      updatedAt: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
      priority: 10,
    },
    {
      taskId: 'task-002',
      status: 'paused',
      progress: 80,
      checkpointData: { currentStep: 'audio-normalization', videoId: 'vid-456' },
      updatedAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
      priority: 5,
    },
  ]);

  const [activeTask, setActiveTask] = useState<TaskCheckpoint | null>(null);
  const [runnerMessage, setRunnerMessage] = useState<string>('စနစ်အဆင်သင့်ဖြစ်ပါပြီ (System ready)');
  const [errorState, setErrorState] = useState<string | null>(null);

  const runner = ScheduledRunnerManager.getInstance();

  const handleSelectAndResumeNext = () => {
    setErrorState(null);
    const next = runner.selectNextReadyTask(tasks);
    if (!next) {
      setRunnerMessage('ဆောင်ရွက်ရန် တာဝန်အသစ် မရှိပါ (No ready tasks available)');
      return;
    }

    const result = runner.resumeFromCheckpoint(next);
    if (!result.success) {
      setErrorState(result.error || 'စစ်ဆေးချက် တင်သွင်းမှု မအောင်မြင်ပါ (Checkpoint resume failed)');
      setTasks(tasks.map((t) => (t.taskId === next.taskId ? result.resumedTask : t)));
      return;
    }

    setActiveTask(result.resumedTask);
    setTasks(tasks.map((t) => (t.taskId === result.resumedTask.taskId ? result.resumedTask : t)));
    setRunnerMessage(`တာဝန် ${result.resumedTask.taskId} ကို အောင်မြင်စွာ ပြန်လည်စတင်လိုက်ပါပြီ`);
  };

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 text-white shadow-xl aspect-video flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold flex items-center gap-2">
            <Clock className="w-5 h-5 text-purple-400" />
            ချိန်းဆိုထားသော တာဝန်များ (Scheduled Runner)
          </h3>
          <span className="text-xs bg-purple-950 text-purple-300 px-3 py-1 rounded-full border border-purple-800">
            16:9 Landscape Ready
          </span>
        </div>
        <p className="text-sm text-gray-400 mb-4">
          နောက်လာမည့် တာဝန်ကို အလိုအလျောက် ရွေးချယ်ပြီး သိမ်းဆည်းထားသော အနေအထားမှ ဆက်လက်ဆောင်ရွက်ပါ။
        </p>

        {errorState && (
          <div className="mb-4 p-3 bg-red-950/80 border border-red-800 rounded-lg text-red-300 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorState}</span>
          </div>
        )}

        <div className="space-y-2 mb-4">
          {tasks.map((task) => (
            <div
              key={task.taskId}
              className={`flex items-center justify-between p-3 rounded-lg border ${
                activeTask?.taskId === task.taskId
                  ? 'bg-purple-900/30 border-purple-500'
                  : 'bg-gray-800/50 border-gray-700'
              }`}
            >
              <div>
                <div className="font-medium text-sm flex items-center gap-2">
                  {task.taskId}
                  <span
                    className={`text-xs px-2 py-0.5 rounded ${
                      task.status === 'running'
                        ? 'bg-blue-900 text-blue-200'
                        : task.status === 'paused'
                        ? 'bg-amber-900 text-amber-200'
                        : 'bg-green-900 text-green-200'
                    }`}
                  >
                    {task.status}
                  </span>
                </div>
                <div className="text-xs text-gray-400 mt-1">
                  တိုးတက်မှု (Progress): {task.progress}% | ဦးစားပေး (Priority): {task.priority}
                </div>
              </div>
              <div className="text-xs text-gray-500">
                {new Date(task.updatedAt).toLocaleTimeString()}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-gray-800 pt-4">
        <span className="text-xs text-gray-300 flex items-center gap-1">
          <CheckCircle2 className="w-4 h-4 text-green-400" />
          {runnerMessage}
        </span>
        <button
          onClick={handleSelectAndResumeNext}
          className="bg-purple-600 hover:bg-purple-500 text-white font-medium px-4 py-2 rounded-lg text-sm flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Play className="w-4 h-4" />
          တာဝန်ဆက်လုပ်ရန် (Resume Next)
        </button>
      </div>
    </div>
  );
};
