import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Upload, CheckCircle2, AlertCircle, Play, Film, Sparkles, ShieldCheck } from 'lucide-react';

export function FinalVideoReviewer() {
  const [isUploading, setIsUploading] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzed, setAnalyzed] = useState(false);

  const handleUpload = () => {
    setIsUploading(true);
    setTimeout(() => {
      setIsUploading(false);
      setHasVideo(true);
      setAnalyzed(false);
    }, 1200);
  };

  const handleAnalyze = () => {
    setIsAnalyzing(true);
    setTimeout(() => {
      setIsAnalyzing(false);
      setAnalyzed(true);
    }, 1500);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
          <Film className="h-6 w-6 text-primary" />
          နောက်ဆုံးဗီဒီယို သုံးသပ်စစ်ဆေးသူ (Final Video Reviewer)
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          ၁၆:၉ အချိုးအစားရှိသော အပြီးသတ်ဗီဒီယိုများကို တင်ပြီး ပထမစက္ကန့်အစ၊ အရှိန်အဟုန်၊ ဖြတ်တောက်မှုများနှင့် ထင်ရှားမှုကို စစ်ဆေးပါ။
        </p>
      </div>

      {!hasVideo ? (
        <Card className="border-slate-800 bg-slate-900/50 backdrop-blur">
          <CardHeader>
            <CardTitle className="text-lg text-white">ဗီဒီယိုဖိုင် တင်သွင်းရန်</CardTitle>
            <CardDescription className="text-slate-400">
              ၁၆:၉ (16:9 Landscape) အချိုးအစားသာ လက်ခံပါသည်။ အတူတူ ဖြတ်တောက်ခြင်းမရှိပါ။
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center p-12 border-2 border-dashed border-slate-700 rounded-lg bg-slate-950/40">
            <Film className="h-12 w-12 text-slate-500 mb-4" />
            <p className="text-sm text-slate-300 font-medium mb-1">
              ဗီဒီယိုဖိုင်ကို ဤနေရာသို့ ဆွဲထည့်ပါ သို့မဟုတ် ရွေးချယ်ပါ
            </p>
            <p className="text-xs text-slate-500 mb-6">MP4, MKV သို့မဟုတ် MOV (အများဆုံး 2GB)</p>
            <Button onClick={handleUpload} disabled={isUploading} className="gap-2">
              {isUploading ? (
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  တင်နေသည်...
                </span>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  ဗီဒီယိုဖိုင် ရွေးချယ်ရန်
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 md:grid-cols-3">
          <div className="md:col-span-2 space-y-4">
            {/* 16:9 Aspect Ratio Container */}
            <div className="relative w-full aspect-[16/9] bg-black rounded-lg overflow-hidden border border-slate-800 shadow-xl flex items-center justify-center group">
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60" />
              <div className="absolute inset-0 flex items-center justify-center">
                <button className="h-16 w-16 rounded-full bg-primary/90 hover:bg-primary flex items-center justify-center text-white shadow-lg transition-transform transform group-hover:scale-105">
                  <Play className="h-8 w-8 ml-1" />
                </button>
              </div>
              <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-xs text-slate-300">
                <Badge variant="outline" className="bg-slate-900/80 border-slate-700 text-slate-200">
                  16:9 Landscape Mode
                </Badge>
                <span>00:00 / 03:45</span>
              </div>
            </div>

            <div className="flex justify-between items-center">
              <Button variant="outline" onClick={() => setHasVideo(false)} className="border-slate-700 text-slate-300">
                အခြားဗီဒီယို တင်မည်
              </Button>
              <Button onClick={handleAnalyze} disabled={isAnalyzing} className="gap-2">
                {isAnalyzing ? (
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    သုံးသပ်စစ်ဆေးနေသည်...
                  </span>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    အသေးစိတ် သုံးသပ်ရန်
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="space-y-4">
            <Card className="border-slate-800 bg-slate-900/50">
              <CardHeader>
                <CardTitle className="text-base text-white flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-emerald-400" />
                  ထုတ်ဝေရန် အသင့်ဖြစ်မှု
                </CardTitle>
                <CardDescription className="text-slate-400">
                  ဗီဒီယို အရည်အသွေး ဆန်းစစ်ချက်
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!analyzed ? (
                  <div className="text-center py-6 text-slate-400 text-sm">
                    "အသေးစိတ် သုံးသပ်ရန်" ကိုနှိပ်၍ ရလဒ်များကို ကြည့်ရှုပါ။
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>ပထမစက္ကန့်အစ (Hook)</span>
                        <span className="text-emerald-400 font-semibold">ကောင်းမွန်သည်</span>
                      </div>
                      <Progress value={85} className="h-2 bg-slate-800" />
                    </div>

                    <div className="space-y-2">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>အသံပိုင်းဆိုင်ရာ (Audio)</span>
                        <span className="text-amber-400 font-semibold">အလယ်အလတ်</span>
                      </div>
                      <Progress value={65} className="h-2 bg-slate-800" />
                    </div>

                    <Alert className="bg-slate-950/60 border-slate-800 text-slate-300">
                      <AlertCircle className="h-4 w-4 text-primary" />
                      <AlertTitle className="text-white font-medium text-sm">အကြံပြုချက်</AlertTitle>
                      <AlertDescription className="text-xs text-slate-400 mt-1">
                        ပထမ ၃ စက္ကန့်တွင် ပိုမိုရင်ခုန်စရာကောင်းသော အခန်းများကို ထည့်သွင်းခြင်းဖြင့် ကြည့်ရှုမှုကို မြှင့်တင်နိုင်ပါသည်။
                      </AlertDescription>
                    </Alert>
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
