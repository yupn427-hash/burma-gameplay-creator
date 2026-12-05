export interface MaintenanceCheckResult {
  id: string;
  category: 'deploy' | 'task' | 'test' | 'dependency';
  status: 'success' | 'warning' | 'error' | 'loading';
  titleBurmese: string;
  titleEnglish: string;
  messageBurmese: string;
  timestamp: string;
}

export function checkFailedDeploys(deployLogs: Array<{ status: string; timestamp: string }> = []): MaintenanceCheckResult {
  const hasFailed = deployLogs.some(d => d.status === 'failed');
  return {
    id: 'deploy-check',
    category: 'deploy',
    status: hasFailed ? 'error' : 'success',
    titleBurmese: 'ထုတ်ဝေမှု အခြေအနေ (Deploy Status)',
    titleEnglish: 'Deploy Status',
    messageBurmese: hasFailed ? 'မအောင်မြင်သော ထုတ်ဝေမှုများ တွေ့ရှိရပါသည်။' : 'ထုတ်ဝေမှုများ အားလုံး အောင်မြင်ပါသည်။',
    timestamp: new Date().toISOString(),
  };
}

export function checkStaleTasks(tasks: Array<{ updated_at: string; status: string }> = []): MaintenanceCheckResult {
  const now = Date.now();
  const staleThreshold = 7 * 24 * 60 * 60 * 1000;
  const hasStale = tasks.some(t => t.status === 'queued' && (now - new Date(t.updated_at).getTime() > staleThreshold));
  return {
    id: 'stale-task-check',
    category: 'task',
    status: hasStale ? 'warning' : 'success',
    titleBurmese: 'ရပ်ဆိုင်းနေသော တာဝန်များ (Stale Tasks)',
    titleEnglish: 'Stale Tasks Check',
    messageBurmese: hasStale ? 'ကြာရှည်စွာ မပြီးမြောက်သေးသော တာဝန်များ ရှိနေပါသည်။' : 'တာဝန်များ အားလုံး ပုံမှန်ရှိပါသည်။',
    timestamp: new Date().toISOString(),
  };
}

export function checkFlakyTests(testRuns: Array<{ flaky: boolean }> = []): MaintenanceCheckResult {
  const hasFlaky = testRuns.some(t => t.flaky);
  return {
    id: 'flaky-test-check',
    category: 'test',
    status: hasFlaky ? 'warning' : 'success',
    titleBurmese: 'မတည်ငြိမ်သော စမ်းသပ်မှုများ (Flaky Tests)',
    titleEnglish: 'Flaky Tests Check',
    messageBurmese: hasFlaky ? 'မတည်ငြိမ်သည့် စမ်းသပ်ချက်များ တွေ့ရှိရပါသည်။' : 'စမ်းသပ်မှု အားလုံး တည်ငြိမ်ပါသည်။',
    timestamp: new Date().toISOString(),
  };
}

export function checkDependencyRisks(dependencies: Array<{ vulnerable: boolean }> = []): MaintenanceCheckResult {
  const hasRisk = dependencies.some(d => d.vulnerable);
  return {
    id: 'dependency-risk-check',
    category: 'dependency',
    status: hasRisk ? 'error' : 'success',
    titleBurmese: 'မှီခိုမှု အန္တရာယ်များ (Dependency Risks)',
    titleEnglish: 'Dependency Risk Check',
    messageBurmese: hasRisk ? 'လုံခြုံရေး အားနည်းချက်ရှိသော မှီခိုမှုများ တွေ့ရှိရပါသည်။' : 'မှီခိုမှုများ လုံခြုံစိတ်ချရပါသည်။',
    timestamp: new Date().toISOString(),
  };
}

export function runScheduledMaintenance(data: {
  deploys?: Array<{ status: string; timestamp: string }>;
  tasks?: Array<{ updated_at: string; status: string }>;
  tests?: Array<{ flaky: boolean }>;
  dependencies?: Array<{ vulnerable: boolean }>;
} = {}): MaintenanceCheckResult[] {
  return [
    checkFailedDeploys(data.deploys),
    checkStaleTasks(data.tasks),
    checkFlakyTests(data.tests),
    checkDependencyRisks(data.dependencies),
  ];
}
