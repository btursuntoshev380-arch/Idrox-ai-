// api/image.js - IDROX AI rasm - qiz chizmaydi, tarjima qiladi
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  try {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const message = String(body?.message || '').trim();
    const lower = message.toLowerCase();
    const lang = body?.lang || 'uz';

    // 1. Faqat "Rasm chizib ber" desa - CHIZMAYDI, SO'RAYDI
    const onlyRasm = /^(rasm chizib ber|rasm chiz|rasm|chiz|narisuy|draw|draw a picture|нарисуй)[.!? ]*$/i.test(message);
    if (onlyRasm) {
      const q = lang==='ru' ? 'Chto narisovat?' : lang==='en' ? 'What should I draw?' : 'Nima chizay? Qanaqa rasm kerak?';
      return res.status(200).json({ reply: q });
    }

    // 2. TARJIMA - o'zbekcha / ruscha / boshqa tildan inglizchaga
    let prompt = message;
    prompt = prompt.replace(/rasmini chiz|rasmni chiz|rasm chizib ber|rasm chiz|rasm|chiz|нарисуй|draw/gi, '').trim();
    const dict = [
      ['moshina','car'],['mashina','car'],['mashinani','car'],['moshinani','car'],['avtomobil','car'],
      ['sigir','cow'],['sigirni','cow'],['sigir rasmini','cow'],
      ['mushuk','cat'],['mushukni','cat'],['itni','dog'],['it ','dog'],['otni','horse'],['ot ','horse'],
      ["qo'y",'sheep'],['echki','goat'],['tovuq','chicken'],['quyon','rabbit'],
      ['uy','house'],['uyini','house'],['gul','flower'],['daraxt','tree'],['tog','mountain'],['dengiz','sea'],
      ['bola','child'],['erkak','man'],['ayol','woman'],['qiz','girl'],['ogil','boy'],
      ['mashina','car'],['samolyot','airplane'],['poyezd','train'],['velosiped','bicycle'],
      ['olma','apple'],['non','bread'],['tandir','tandoor oven'],
      ['машина','car'],['корова','cow'],['кошка','cat'],['собака','dog'],['лошадь','horse'],['дом','house'],
      ['car','car'],['cow','cow'],['cat','cat'],['dog','dog']
    ];
    for (const [from,en] of dict) {
      prompt = prompt.replace(new RegExp(from,'gi'), en);
    }
    prompt = prompt.trim();
    // 3. XAVFSIZLIK: agar moshina / sigir so'ralgan bo'lsa - qiz so'zi umuman bo'lmasin
    if (lower.includes('moshina') || lower.includes('mashina')) prompt = 'a car, photorealistic';
    if (lower.includes('sigir')) prompt = 'a cow in a green meadow, photorealistic';
    if (!prompt) prompt = 'a beautiful landscape';
    // Agar promptda hali ham "girl" bo'lsa-yu, asl so'rovda qiz yo'q bo'lsa - olib tashla
    if (!lower.includes('qiz') && !lower.includes('girl') && !lower.includes('девочка')) {
      prompt = prompt.replace(/girl/gi,'').trim();
      if (!prompt) prompt = 'a beautiful landscape';
    }
    const seed = Math.floor(Math.random()*1000000);
    const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt + ', high quality, detailed') + '?seed=' + seed + '&width=1024&height=1024&nologo=true';
    return res.status(200).json({ image: url, reply: '' });
  } catch(e) {
    return res.status(200).json({ reply: 'Nima chizay? Qanaqa rasm kerak?' });
  }
}
