export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS, GET');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') return res.status(200).json({ ok: true, message: 'API ishlayapti' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Faqat POST' });

  // O'zbekchadan inglizchaga oddiy lug'at - AI tarjima ishlamasa zaxira
  function uzToEn(text) {
    const map = [
      ['mashina', 'car'], ['moshina', 'car'], ['avtomobil', 'car'],
      ['yuk mashinasi', 'truck'], ['traktor', 'tractor'], ['velosiped', 'bicycle'],
      ['mushuk', 'cat'], ['it', 'dog'], ['kuchuk', 'dog'], ['ot', 'horse'],
      ['sigir', 'cow'], ['qo\'y', 'sheep'], ['echki', 'goat'], ['tovuq', 'chicken'],
      ['qush', 'bird'], ['baliq', 'fish'], ['sher', 'lion'], ['yo\'lbars', 'tiger'],
      ['qiz', 'girl'], ['bola', 'child'], ['o\'g\'il bola', 'boy'], ['ayol', 'woman'],
      ['erkak', 'man'], ['chol', 'old man'], ['kampir', 'old woman'],
      ['uy', 'house'], ['qishloq', 'village'], ['shahar', 'city'], ['ko\'cha', 'street'],
      ['bog\'', 'garden'], ['daraxt', 'tree'], ['gul', 'flower'], ['tog\'', 'mountain'],
      ['dengiz', 'sea'], ['daryo', 'river'], ['ko\'l', 'lake'], ['osmon', 'sky'],
      ['quyosh', 'sun'], ['oy', 'moon'], ['yulduz', 'star'], ['bulut', 'cloud'],
      ['qizil', 'red'], ['ko\'k', 'blue'], ['yashil', 'green'], ['oq', 'white'],
      ['qora', 'black'], ['sariq', 'yellow'], ['pushti', 'pink'],
      ['katta', 'big'], ['kichik', 'small'], ['chiroyli', 'beautiful'], ['tez', 'fast'],
      ['yo\'lda', 'on the road'], ['uyda', 'at home'], ['o\'rmonda', 'in the forest'],
      ['non', 'bread'], ['tandir', 'tandoor oven'], ['osh', 'pilaf'], ['kabob', 'kebab'],
      ['o\'qituvchi', 'teacher'], ['shifokor', 'doctor'], ['dehqon', 'farmer']
    ];
    let out = ' ' + String(text).toLowerCase() + ' ';
    for (const [uz, en] of map) out = out.split(uz).join(' ' + en + ' ');
    return out.trim();
  }

  // AI bilan tarjima qilish - o'zbekcha promptni inglizcha rasm promptiga aylantiradi
  async function translateWithAI(uzText) {
    if (!process.env.GEMINI_API_KEY) return null;
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: "Translate this Uzbek request into a short English image generation prompt. Return ONLY the English prompt, no explanation, no quotes. Uzbek: " + uzText }] }]
        })
      });
      const d = await r.json();
      const t = d.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
      if (t && t.length > 2 && t.length < 300) return t;
      return null;
    } catch { return null; }
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    body = body || {};
    const message = body.message || body.prompt || body.text || body.question || body.input || '';
    if (!message) return res.status(400).json({ error: 'Xabar kelmadi' });

    const text = String(message).toLowerCase();

    // --- RASM SO'RALGAN BO'LSA ---
    const isImage = text.includes('rasm') || text.includes('chiz') || text.includes('draw') || text.includes('image') || text.includes('rasmini') || text.includes('rasmni');
    if (isImage) {
      let clean = String(message)
        .replace(/rasmni chiz|rasmini chiz|rasm chizib ber|rasm chiz|chizib ber|rasmini|rasmni|rasm|chiz/gi, '')
        .trim();
      if (!clean) clean = String(message);

      // 1. Avval AI tarjima qiladi
      let english = await translateWithAI(clean);
      // 2. AI ishlamasa - lug'at ishlaydi
      if (!english) english = uzToEn(clean);
      if (!english) english = 'beautiful landscape';

      const quality = ', photorealistic, ultra detailed, high quality, sharp focus, professional photography, 4k, realistic lighting';
      const encoded = encodeURIComponent(english + quality);
      const seed = Math.floor(Math.random() * 1000000);
      const imageUrl = `https://image.pollinations.ai/prompt/${encoded}?width=1280&height=720&seed=${seed}&nologo=true&model=flux&enhance=true`;
      const reply = `Rasm tayyor! 🎨\n\nSo'rovingiz: ${clean}\n\n${imageUrl}`;
      return res.status(200).json({ reply, response: reply, text: reply, image: imageUrl, imageUrl: imageUrl, url: imageUrl });
    }

    const prompt = "Sen IDROX AI san. O'zbek tilida qisqa va aniq javob ber. Savol: " + String(message);

    // 1. Gemini - kuchlisi avval
    if (process.env.GEMINI_API_KEY) {
      const geminiModels = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];
      for (const model of geminiModels) {
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
          });
          const d = await r.json();
          if (r.ok) {
            const reply = d.candidates?.[0]?.content?.parts?.[0]?.text || '';
            if (reply) return res.status(200).json({ reply, response: reply, text: reply });
          }
        } catch {}
      }
    }

    // 2. OpenRouter - bepul modellar
    if (process.env.OPENROUTER_API_KEY) {
      const orModels = ['meta-llama/llama-3.3-70b-instruct:free', 'deepseek/deepseek-chat-v3.1:free', 'google/gemma-3-27b-it:free', 'qwen/qwen3-235b-a22b:free'];
      for (const model of orModels) {
        try {
          const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
              'Content-Type': 'application/json',
              'HTTP-Referer': 'https://ashen.vercel.app',
              'X-Title': 'IDROX AI'
            },
            body: JSON.stringify({
              model: model,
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
        } catch {}
      }
    }

    return res.status(500).json({ error: 'Hamma model band. 2 daqiqadan keyin 1 marta urinib koring.' });

  } catch (e) {
    return res.status(500).json({ error: 'Server xatosi: ' + e.message });
  }
                                }
