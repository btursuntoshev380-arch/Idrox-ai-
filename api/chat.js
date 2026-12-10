export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS, GET');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') return res.status(200).json({ ok: true, message: 'API ishlayapti' });
  if (req.method !== 'POST') return res.status(200).json({ reply: 'Faqat POST' });

  // Lug'at - faqat to'liq so'zni almashtiradi, so'z ichini buzmaydi
  // Masalan: "it" - "kitob" ichidagi "it" ga tegmaydi
  function uzToEn(text) {
    let out = ' ' + String(text).toLowerCase() + ' ';
    const map = {
      'sigir': 'cow', 'buzoq': 'calf', 'ot': 'horse',
      'mashina': 'car', 'moshina': 'car', 'avtomobil': 'car',
      'yuk mashinasi': 'truck', 'traktor': 'tractor', 'velosiped': 'bicycle', 'mototsikl': 'motorcycle',
      'mushuk': 'cat', 'it': 'dog', 'kuchuk': 'dog', 'kuchukcha': 'puppy',
      "qo'y": 'sheep', 'echki': 'goat', 'tovuq': 'chicken', "xo'roz": 'rooster',
      'qush': 'bird', 'baliq': 'fish', 'sher': 'lion', "yo'lbars": 'tiger',
      'ayiq': 'bear', "bo'ri": 'wolf', 'tulki': 'fox', 'quyon': 'rabbit',
      'ilon': 'snake', 'qurbaqa': 'frog', 'kapalak': 'butterfly', 'ari': 'bee',
      'qiz': 'girl', 'bola': 'child', "o'g'il bola": 'boy', 'qiz bola': 'girl',
      'ayol': 'woman', 'erkak': 'man', 'chol': 'old man', 'kampir': 'old woman', 'chaqaloq': 'baby', 'odam': 'person',
      'uy': 'house', 'qishloq': 'village', 'shahar': 'city', "ko'cha": 'street',
      "bog'": 'garden', 'daraxt': 'tree', 'gul': 'flower', "tog'": 'mountain',
      'dengiz': 'sea', 'daryo': 'river', "ko'l": 'lake', 'osmon': 'sky',
      'quyosh': 'sun', 'oy': 'moon', 'yulduz': 'star', 'bulut': 'cloud',
      'qizil': 'red', "ko'k": 'blue', 'yashil': 'green', 'oq': 'white',
      'qora': 'black', 'sariq': 'yellow', 'pushti': 'pink', 'jigarrang': 'brown',
      'katta': 'big', 'kichik': 'small', 'chiroyli': 'beautiful', 'tez': 'fast',
      "yo'lda": 'on the road', 'uyda': 'at home', "o'rmonda": 'in the forest',
      'dalada': 'in the field', "o'tloqda": 'in the meadow',
      'non': 'bread', 'tandir': 'tandoor oven', 'osh': 'pilaf', 'kabob': 'kebab',
      'somsa': 'samsa', 'choy': 'tea', 'olma': 'apple', 'uzum': 'grapes',
      "o'qituvchi": 'teacher', 'shifokor': 'doctor', 'dehqon': 'farmer', 'oshpaz': 'cook'
    };
    // Uzun so'zlar avval: "yuk mashinasi" -> "yuk" dan oldin
    const keys = Object.keys(map).sort((a, b) => b.length - a.length);
    for (const uz of keys) {
      const en = map[uz];
      // Faqat so'z boshida / oxirida bo'lsa almashtiramiz
      out = out.split(' ' + uz + ' ').join(' ' + en + ' ');
      out = out.split(' ' + uz + ',').join(' ' + en + ',');
    }
    return out.trim();
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    body = body || {};
    const message = body.message || body.prompt || body.text || body.question || body.input || '';
    if (!message) return res.status(200).json({ reply: 'Xabar kelmadi, yana yozing' });

    const text = String(message).toLowerCase();

    // --- RASM: AI ga murojaat YO'Q, darhol chizadi ---
    // Eski koddagi translateWithAI butunlay olib tashlandi - u Server 500 ning sababi edi
    const isImage = text.includes('rasm') || text.includes('chiz') || text.includes('draw') || text.includes('image') || text.includes('rasmini') || text.includes('rasmni');
    if (isImage) {
      let clean = String(message)
        .replace(/rasmini chizib ber|rasmni chizib ber|rasm chizib ber|rasmini chiz|rasmni chiz|rasm chiz|chizib ber|rasmini|rasmni|rasm|chiz|iltimos/gi, '')
        .replace(/^\s*ber\s+/gi, '')
        .trim();

      if (!clean || clean.length < 3) {
        const reply = `Qanday rasm chizib beray? 😊\n\nMasalan:\n- Sigir rasmini chiz\n- Mashina rasmini chiz\n- Tandirda non yopayotgan ayol rasmini chiz`;
        return res.status(200).json({ reply, response: reply, text: reply });
      }

      const english = uzToEn(clean) || clean;
      const quality = ', photorealistic, ultra detailed, high quality, sharp focus, professional photography, 4k, realistic lighting';
      const encoded = encodeURIComponent(english + quality);
      const seed = Math.floor(Math.random() * 1000000);
      const imageUrl = `https://image.pollinations.ai/prompt/${encoded}?width=1280&height=720&seed=${seed}&nologo=true&model=flux&enhance=true`;
      return res.status(200).json({ reply: '🖼️', response: '🖼️', text: '🖼️', image: imageUrl, imageUrl: imageUrl, url: imageUrl });
    }

    // --- ODDIY SAVOL: hamma modelni urinadi, har biriga 5 soniya ---
    const prompt = "Sen IDROX AI san. O'zbek tilida qisqa va aniq javob ber. Savol: " + String(message);

    if (process.env.GEMINI_API_KEY) {
      const geminiModels = ['gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-1.5-flash'];
      for (const model of geminiModels) {
        try {
          const controller = new AbortController();
          setTimeout(() => controller.abort(), 5000);
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
          });
          const d = await r.json();
          const reply = d.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (r.ok && reply) return res.status(200).json({ reply, response: reply, text: reply });
        } catch {}
      }
    }

    if (process.env.OPENROUTER_API_KEY) {
      const orModels = ['meta-llama/llama-3.3-70b-instruct:free', 'deepseek/deepseek-chat-v3.1:free'];
      for (const model of orModels) {
        try {
          const controller = new AbortController();
          setTimeout(() => controller.abort(), 7000);
          const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
              'Content-Type': 'application/json',
              'HTTP-Referer': 'https://ashen.vercel.app',
              'X-Title': 'IDROX AI'
            },
            signal: controller.signal,
            body: JSON.stringify({
              model: model,
              messages: [
                { role: 'system', content: "Sen IDROX AI san. O'zbek tilida qisqa va aniq javob ber." },
                { role: 'user', content: String(message) }
              ],
              max_tokens: 800
            })
          });
          const d = await r.json();
          const reply = d.choices?.[0]?.message?.content || '';
          if (r.ok && reply) return res.status(200).json({ reply, response: reply, text: reply });
        } catch {}
      }
    }

    const fallback = `Hozir AI biroz band. 1 daqiqadan keyin yana urinib ko'ring. 😊`;
    return res.status(200).json({ reply: fallback, response: fallback, text: fallback });

  } catch (e) {
    return res.status(200).json({ reply: "Xatolik bo'ldi, yana bir marta urinib ko'ring.", response: "Xatolik bo'ldi, yana bir marta urinib ko'ring.", text: "Xatolik bo'ldi, yana bir marta urinib ko'ring." });
  }
                                   }
