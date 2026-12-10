
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    let prompt = '';
    if (req.method === 'GET') {
      prompt = req.query.prompt || req.query.text || req.query.q || '';
    } else {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      body = body || {};
      prompt = body.prompt || body.message || body.text || body.input || '';
    }

    if (!prompt) return res.status(400).json({ error: 'Prompt kelmadi' });

    const clean = String(prompt).replace(/rasm chizib ber|rasm chiz|chizib ber/gi, '').trim() || String(prompt);
    const encoded = encodeURIComponent(clean);
    const seed = Math.floor(Math.random() * 1000000);
    const imageUrl = `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&seed=${seed}&nologo=true&model=flux`;

    // Agar brauzerdan ochilgan bo'lsa - to'g'ridan-to'g'ri rasmga o'tkazamiz
    if (req.method === 'GET' && !req.headers.accept?.includes('application/json')) {
      return res.redirect(302, imageUrl);
    }

    return res.status(200).json({ image: imageUrl, url: imageUrl, prompt: clean });
  } catch (e) {
    return res.status(500).json({ error: 'Rasm xatosi: ' + e.message });
  }
}
