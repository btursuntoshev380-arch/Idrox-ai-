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
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'GEMINI_API_KEY topilmadi' });
    }

    const models = ['gemini-2.0-flash-lite', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-1.5-flash-8b', 'gemini-1.5-flash'];
    let lastError = '';

    for (const model of models) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "Sen IDROX AI san. O'zbek tilida qisqa va aniq javob ber. Savol: " + String(message) }] }]
          })
        }
      );

      const data = await response.json();

      if (response.ok) {
        const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || 'Javob kelmadi';
        return res.status(200).json({ reply: reply, response: reply, text: reply });
      }

      lastError = data?.error?.message || 'javob bermadi';
      console.log(model + ' ishlamadi:', lastError);
      if (response.status === 503 || response.status === 429 || response.status === 404) continue;
      break;
    }

    return res.status(500).json({ error: 'Hamma model band. 1 daqiqadan keyin yana urinib koring.' });

  } catch (e) {
    return res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
}
