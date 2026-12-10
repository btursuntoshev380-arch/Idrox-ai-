export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS, GET');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') return res.status(200).json({ ok: true, message: 'API ishlayapti' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Faqat POST' });

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    body = body || {};
    const message = body.message || body.prompt || body.text || body.question || body.input || '';
    if (!message) return res.status(400).json({ error: 'Xabar kelmadi' });

    const prompt = "Sen IDROX AI san. O'zbek tilida qisqa va aniq javob ber. Savol: " + String(message);
    let geminiErr = 'urinish yoq';
    let openErr = 'urinish yoq';

    // 1. Gemini
    if (process.env.GEMINI_API_KEY) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      const d = await r.json();
      if (r.ok) {
        const reply = d.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (reply) return res.status(200).json({ reply, response: reply, text: reply });
      }
      geminiErr = 'Gemini ' + r.status + ': ' + (d?.error?.message || JSON.stringify(d)).slice(0, 200);
    } else {
      geminiErr = 'GEMINI_API_KEY yoq';
    }

    // 2. OpenRouter
    if (process.env.OPENROUTER_API_KEY) {
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://ashen.vercel.app',
          'X-Title': 'IDROX AI'
        },
        body: JSON.stringify({
          model: 'openai/gpt-oss-20b:free',
          messages: [
            { role: 'system', content: "Sen IDROX AI san. O'zbek tilida qisqa va aniq javob ber." },
            { role: 'user', content: String(message) }
          ],
          max_tokens: 1000
        })
      });
      const d = await r.json();
      if (r.ok) {
        const reply = d.choices?.[0]?.message?.content || '';
        if (reply) return res.status(200).json({ reply, response: reply, text: reply });
      }
      openErr = 'OpenRouter ' + r.status + ': ' + (d?.error?.message || JSON.stringify(d)).slice(0, 200);
    } else {
      openErr = 'OPENROUTER_API_KEY yoq';
    }

    return res.status(500).json({ error: geminiErr + ' | ' + openErr });

  } catch (e) {
    return res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
}
