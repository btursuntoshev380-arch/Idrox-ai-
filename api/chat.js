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

    // Frontend qanday nomda yubormasin, hammasini qabul qilamiz
    const message = body.message || body.prompt || body.text || body.question || body.input || (Array.isArray(body.messages) ? body.messages[body.messages.length - 1]?.content : '');

    if (!message) {
      return res.status(400).json({ error: 'Xabar kelmadi' });
    }

    if (!process.env.OPENROUTER_API_KEY) {
      return res.status(500).json({ error: 'OPENROUTER_API_KEY topilmadi' });
    }

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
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

    const data = await response.json();

    if (!response.ok) {
      console.log('OpenRouter xato:', JSON.stringify(data));
      return res.status(500).json({ error: 'OpenRouter: ' + (data?.error?.message || 'javob bermadi') });
    }

    const reply = data.choices?.[0]?.message?.content || 'Javob kelmadi';
    return res.status(200).json({ reply: reply, response: reply, text: reply });

  } catch (e) {
    console.log('Server xato:', e.message);
    return res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
}
