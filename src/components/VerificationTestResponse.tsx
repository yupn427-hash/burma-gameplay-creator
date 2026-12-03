import React from 'react';

export const VerificationTestResponse: React.FC = () => {
  return (
    <div className="p-6 bg-slate-900 border border-amber-500/30 rounded-xl text-slate-100 max-w-2xl mx-auto my-6">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-3 h-3 rounded-full bg-amber-500" />
        <h2 className="text-xl font-bold text-amber-400">Burma Creator AI — စမ်းသပ် UI နမူနာ</h2>
      </div>
      <p className="text-slate-300 mb-4">
        ဤကတ်သည် UI စမ်းသပ်ရန်အတွက်သာ ဖန်တီးထားသော static demo ဖြစ်သည်။ App ၏ runtime၊ API၊ ဗီဒီယိုလုပ်ဆောင်ချက် သို့မဟုတ် production health ကို အတည်ပြုခြင်း မဟုတ်ပါ။
      </p>
      <div className="text-xs text-slate-400 font-mono bg-slate-950 p-3 rounded border border-slate-800">
        Status: Demo only — production verification not performed
      </div>
    </div>
  );
};

export default VerificationTestResponse;
