import React from 'react';
import { runScheduledMaintenance, MaintenanceCheckResult } from '../utils/maintenance-detector';
import { ShieldAlert, CheckCircle2, AlertTriangle, XCircle, RefreshCw } from 'lucide-react';

interface MaintenanceStatusWidgetProps {
  initialData?: Parameters<typeof runScheduledMaintenance>[0];
}

export const MaintenanceStatusWidget: React.FC<MaintenanceStatusWidgetProps> = ({ initialData }) => {
  const [results, setResults] = React.useState<MaintenanceCheckResult[]>([]);
  const [loading, setLoading] = React.useState(false);

  const runCheck = () => {
    setLoading(true);
    setTimeout(() => {
      setResults(runScheduledMaintenance(initialData));
      setLoading(false);
    }, 300);
  };

  React.useEffect(() => {
    runCheck();
  }, []);

  const getStatusBadge = (status: MaintenanceCheckResult['status']) => {
    switch (status) {
      case 'success':
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-950/80 text-emerald-400 border border-emerald-800/50">
            <CheckCircle2 className="w-3.5 h-3.5" /> အောင်မြင် (Success)
          </span>
        );
      case 'warning':
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-950/80 text-amber-400 border border-amber-800/50">
            <AlertTriangle className="w-3.5 h-3.5" /> သတိပြုရန် (Warning)
          </span>
        );
      case 'error':
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-950/80 text-rose-400 border border-rose-800/50">
            <XCircle className="w-3.5 h-3.5" /> အမှားရှိသည် (Error)
          </span>
        );
      default:
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-800 text-slate-400 border border-slate-700">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" /> စစ်ဆေးနေသည် (Loading)
          </span>
        );
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-xl text-slate-100">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-indigo-950 border border-indigo-800/50 text-indigo-400">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight">ပုံမှန်ထိန်းသိမ်းမှု စစ်ဆေးချက်များ (Scheduled Maintenance)</h2>
            <p className="text-xs text-slate-400">ထုတ်ဝေမှု၊ တာဝန်များ၊ စမ်းသပ်မှုများနှင့် မှီခိုမှု အန္တရာယ်များကို စစ်ဆေးခြင်း။</p>
          </div>
        </div>
        <button
          onClick={runCheck}
          disabled={loading}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
          aria-label="စစ်ဆေးမှု အသစ်ပြုလုပ်ရန် (Run check)"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          ပြန်လည်စစ်ဆေးရန် (Refresh)
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {results.map((res) => (
          <div
            key={res.id}
            className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-4 flex flex-col justify-between gap-3 hover:border-slate-700 transition-colors"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-200">{res.titleBurmese}</h3>
                <p className="text-xs text-slate-500">{res.titleEnglish}</p>
              </div>
              {getStatusBadge(res.status)}
            </div>
            <p className="text-xs text-slate-300 bg-slate-900/50 p-2.5 rounded border border-slate-800">
              {res.messageBurmese}
            </p>
          </div>
        ))}
        {results.length === 0 && !loading && (
          <div className="col-span-full py-8 text-center text-slate-500 text-xs">
            ဒေတာ မရှိသေးပါ။ (No maintenance records found.)
          </div>
        )}
      </div>
    </div>
  );
};
