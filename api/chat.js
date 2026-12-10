export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS, GET');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') return res.status(200).json({ ok: true, message: 'API ishlayapti' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Faqat POST' });

  // O'zbekcha -> Inglizcha lug'at (AI tarjima ishlamasa zaxira)
  function uzToEn(text) {
    const map = [
      ['sigir', 'cow'], ['buzoq', 'calf'], ['ot', 'horse'], ['toy', 'foal'],
      ['mashina', 'car'], ['moshina', 'car'], ['avtomobil', 'car'],
      ['yuk mashinasi', 'truck'], ['traktor', 'tractor'], ['velosiped', 'bicycle'], ['mototsikl', 'motorcycle'],
      ['mushuk', 'cat'], ['it', 'dog'], ['kuchuk', 'dog'], ['kuchukcha', 'puppy'],
      ['qo\'y', 'sheep'], ['echki', 'goat'], ['tovuq', 'chicken'], ['xo\'roz', 'rooster'],
      ['qush', 'bird'], ['baliq', 'fish'], ['sher', 'lion'], ['yo\'lbars', 'tiger'],
      ['ayiq', 'bear'], ['bo\'ri', 'wolf'], ['tulki', 'fox'], ['quyon', 'rabbit'],
      ['ilon', 'snake'], ['qurbaqa', 'frog'], ['kapalak', 'butterfly'], ['ari', 'bee'],
      ['qiz', 'girl'], ['bola', 'child'], ['o\'g\'il bola', 'boy'], ['qiz bola', 'girl'],
      ['ayol', 'woman'], ['erkak', 'man'], ['chol', 'old man'], ['kampir', 'old woman'], ['chaqaloq', 'baby'],
      ['uy', 'house'], ['qishloq', 'village'], ['shahar', 'city'], ['ko\'cha', 'street'],
      ['bog\'', 'garden'], ['daraxt', 'tree'], ['gul', 'flower'], ['tog\'', 'mountain'],
      ['dengiz', 'sea'], ['daryo', 'river'], ['ko\'l', 'lake'], ['osmon', 'sky'],
      ['quyosh', 'sun'], ['oy', 'moon'], ['yulduz', 'star'], ['bulut', 'cloud'],
      ['qizil', 'red'], ['ko\'k', 'blue'], ['yashil', 'green'], ['oq', 'white'],
      ['qora', 'black'], ['sariq', 'yellow'], ['pushti', 'pink'], ['jigarrang', 'brown'],
      ['katta', 'big'], ['kichik', 'small'], ['chiroyli', 'beautiful'], ['tez', 'fast'],
      ['yo\'lda', 'on the road'], ['uyda', 'at home'], ['o\'rmonda', 'in the forest'],
      ['dalada', 'in the field'], ['o\'tloqda', 'in the meadow'],
      ['non', 'bread'], ['tandir', 'tandoor oven'], ['osh', 'pilaf'], ['kabob', 'kebab'],
      ['somsa', 'samsa'], ['choy', 'tea'], ['olma', 'apple'], ['uzum', 'grapes'],
      ['o\'qituvchi', 'teacher'], ['shifokor', 'doctor'], ['dehqon', 'farmer'], ['oshpaz', 'cook']
    ];
    let out = ' ' + String(text).toLowerCase() + ' ';
    for (const [uz, en] of map) out = out.split(uz).join(' ' + en + ' ');
    return out.trim();
  }

  // O'zbekchani AI bilan inglizchaga tarjima qilish
  async function translateWithAI(uzText) {
    if (!process.env.GEMINI_API_KEY) return null;
    const models = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
    for (const model of models) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "Translate this Uzbek request into a short English image generation prompt. Keep the SAME subject, do not add a girl, woman or person unless the user asked for one. Return ONLY the English prompt, no explanation, no quotes. Uzbek: " + uzText }] }]
          })
        });
        const d = await r.json();
        const t = d.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
        if (t && t.length > 2 && t.length < 300) return t;
      } catch {}
    }
    return null;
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
        .replace(/rasmini chizib ber|rasmni chizib ber|rasm chizib ber|rasmini chiz|rasmni chiz|rasm chiz|chizib ber|rasmini|rasmni|rasm|chiz|ber|iltimos/gi, '')
        .trim();

      // NIMA chizish kerakligi aytilmagan bo'lsa - rasm chizmaydi, so'raydi
      if (!clean || clean.length < 3) {
        const reply = `Qanday rasm chizib beray? 😊\n\nMasalan:\n- Sigir rasmini chiz\n- Mashina rasmini chiz\n- Tandirda non yopayotgan ayol rasmini chiz`;
        return res.status(200).json({ reply, response: reply, text: reply });
      }

      // 1. Avval lug'at bilan tarjima qilamiz - aniq bo'ladi
      const dict = uzToEn(clean);
      // 2. Keyin AI tarjima qiladi - agar lug'atda yo'q so'z bo'lsa
      let english = await translateWithAI(clean);
      // 3. Agar AI tarjimada "girl / woman" qo'shib yuborgan bo'lsa-yu, sen so'ramagan bo'lsang - lug'atni olamiz
      const askedPerson = clean.toLowerCase().includes('qiz') || clean.toLowerCase().includes('ayol') || clean.toLowerCase().includes('erkak') || clean.toLowerCase().includes('bola') || clean.toLowerCase().includes('odam');
      if (english && !askedPerson && /girl|woman| lady/i.test(english)) {
        english = dict;
      }
      if (!english) english = dict;
      if (!english) english = clean;

      const quality = ', photorealistic, ultra detailed, high quality, sharp focus, professional photography, 4k, realistic lighting';
      const encoded = encodeURIComponent(english + quality);
      const seed = Math.floor(Math.random() * 1000000);
      const imageUrl = `https://image.pollinations.ai
