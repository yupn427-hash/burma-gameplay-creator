// model-provider.mjs
export async function callGemini(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.MODEL || 'gemini-2.0-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (res.ok) {
      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
      return { ok: true, text };
    }
    if ((res.status === 503 || res.status === 429) && attempt === 1) {
      await new Promise(r => setTimeout(r, 5000));
      continue;
    }
    return { ok: false, status: res.status, reason: `gemini_${res.status}` };
  }
  return { ok: false, status: 503, reason: 'gemini_503' };
}
export function parseOutput(text) {
  if (!text?.trim()) return { summary: 'Empty', files: [], outcome: 'no_changes' };
  try { return JSON.parse(text); } catch {}
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s !== -1 && e > s) { try { return JSON.parse(text.slice(s, e + 1)); } catch {} }
  return { summary: text.slice(0, 500), files: [], outcome: 'no_changes', raw: text };
}
