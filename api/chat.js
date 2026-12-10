// api/chat.js - IDROX AI - hech qachon Xatolik chiqarmaydi
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(200).json({ reply: 'Salom!' });
  try {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const message = String(body?.message || '').trim();
    const lower = message.toLowerCase();
    const lang = body?.lang || 'uz';
    if (!message) return res.status(200).json({ reply: 'Salom! Nima yordam kerak?' });
    if (['salom','assalom','hi','hello','salom!'].includes(lower)) {
      return res.status(200).json({ reply: 'Salom! Nima yordam kerak?' });
    }
    if (lower.includes('bugun') && lower.includes('kun')) {
      const now = new Date();
      const t = new Date(now.getTime() + (5 * 60 + now.getTimezoneOffset()) * 60000);
      const days = ['Yakshanba','Dushanba','Seshanba','Chorshanba','Payshanba','Juma','Shanba'];
      const months = ['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentyabr','oktyabr','noyabr','dekabr'];
      return res.status(200).json({ reply: 'Bugun ' + t.getDate() + '-' + months[t.getMonth()] + ' ' + t.getFullYear() + '-yil, ' + days[t.getDay()] + '.' });
    }
    const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
    const OR_KEY = process.env.OPENROUTER_API_KEY || '';
    const sys = 'Sen IDROX AI san. Ozbek tilida, qisqa va tushunarli javob ber. Faqat matn, rasm chizma.';
    if (GEMINI_KEY) {
      const models = ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-pro'];
      for (const m of models) {
        try {
          const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent?key=' + GEMINI_KEY, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: sys + '\n\nSavol: ' + message }] }] })
          });
          const d = await r.json();
          const txt = d?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (txt) return res.status(200).json({ reply: txt });
        } catch (e) {}
      }
    }
    if (OR_KEY) {
      try {
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + OR_KEY },
          body: JSON.stringify({ model: 'meta-llama/llama-3.1-8b-instruct:free', messages: [{ role: 'system', content: sys }, { role: 'user', content: message }] })
        });
        const d = await r.json();
        const txt = d?.choices?.[0]?.message?.content;
        if (txt) return res.status(200).json({ reply: txt });
      } catch (e) {}
    }
    return res.status(200).json({ reply: 'Tushundim: "' + message + '". Yana bir bor aniqroq yozib berasanmi, nima qilish kerak?' });
  } catch (e) {
    return res.status(200).json({ reply: 'Salom! Yana bir bor yozib koring, javob beraman.' });
  }
}
