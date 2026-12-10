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

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: "Sen IDROX AI san. O'zbek tilida qisqa va aniq javob ber. Savol: " + String(message) }] }]
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.log('Gemini xato:', JSON.stringify(data));
      return res.status(500).json({ error: 'Gemini: ' + (data?.error?.message || 'javob bermadi') });
    }

    const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || 'Javob kelmadi';
    return res.status(200).json({ reply: reply, response: reply, text: reply });

  } catch (e) {
    return res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
}
