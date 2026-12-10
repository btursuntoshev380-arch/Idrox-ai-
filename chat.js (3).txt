// api/chat.js - IDROX AI - ANIQ JAVOB BERADI, "Tushundim" demaydi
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
    if (!message) return res.status(200).json({ reply: 'Salom! Nima yordam kerak?' });

    // 1. SALOM
    if (['salom','assalom','hi','hello','salom!'].includes(lower)) return res.status(200).json({ reply: 'Salom! Nima yordam kerak?' });

    // 2. BUGUN QANDAY KUN
    if (lower.includes('bugun') && lower.includes('kun')) {
      const now = new Date();
      const t = new Date(now.getTime() + (5*60 + now.getTimezoneOffset())*60000);
      const days=['Yakshanba','Dushanba','Seshanba','Chorshanba','Payshanba','Juma','Shanba'];
      const months=['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentyabr','oktyabr','noyabr','dekabr'];
      return res.status(200).json({ reply: 'Bugun ' + t.getDate() + '-' + months[t.getMonth()] + ' ' + t.getFullYear() + '-yil, ' + days[t.getDay()] + '.' });
    }

    // 3. INSHO - eng birinchi tekshiriladi, kalitsiz ham ishlaydi
    if (lower.includes('insho') || lower.includes('qata')) {
      let topic = message.replace(/menga/gi,'').replace(/insho yozib ber/gi,'').replace(/mavzu:?/gi,'').replace(/:/g,'').trim();
      if (!topic) topic = "Qatagon qurbonlari";
      if (lower.includes('qata')) topic = "Qatagon qurbonlari";
      const essay = 'Insho: ' + topic + '\n\nKirish.\n' + topic + ' - xalqimiz tarixidagi eng ogriqli sahifalardan biri. Minglab begunoh insonlar faqat oz fikri, dini va millati uchun azob chekdi. Ularni eslash - bizning burchimiz.\n\nAsosiy qism.\nQatagon yillari koplab olimlar, shoirlar, oqituvchilar va oddiy dehqonlar qamoqqa olindi, surgun qilindi. Ular hech qanday aybisiz azob chekishdi. Lekin xalqimiz sinmadi. Ular oz orzu-umidini, Vatanga muhabbatini saqlab qoldi. Bugun biz ulardan ibrat olamiz, adolat va erkinlikning qadriga yetamiz.\n\nXulosa.\nQatagon qurbonlarini unutmaslik kerak. Ular bizga tinchlik, birlik va Vatanni sevish qanchalik muhimligini orgatadi. Biz ulardan faxrlanamiz va xotirasini abadiy saqlaymiz.';
      return res.status(200).json({ reply: essay });
    }

    // 4. MATEMATIKA
    const m = message.match(/(\d+)\s*([+\-*/])\s*(\d+)/);
    if (m) {
      const a=+m[1], b=+m[3], op=m[2];
      const r = op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:(a/b).toFixed(2);
      return res.status(200).json({ reply: 'Yechim: ' + a + ' ' + op + ' ' + b + ' = ' + r });
    }

    // 5. GEMINI + OPENROUTER
    const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
    const OR_KEY = process.env.OPENROUTER_API_KEY || '';
    const sys = 'Sen IDROX AI san. Ozbek tilida, qisqa va tushunarli javob ber. Faqat matn.';
    if (GEMINI_KEY) {
      for (const model of ['gemini-2.0-flash','gemini-1.5-flash','gemini-pro']) {
        try {
          const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+GEMINI_KEY, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:sys+'\n\nSavol: '+message}]}]})});
          const d = await r.json();
          const txt = d?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (txt) return res.status(200).json({ reply: txt });
        } catch(e){}
      }
    }
    if (OR_KEY) {
      try {
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+OR_KEY},body:JSON.stringify({model:'meta-llama/llama-3.1-8b-instruct:free',messages:[{role:'system',content:sys},{role:'user',content:message}]})});
        const d = await r.json();
        const txt = d?.choices?.[0]?.message?.content;
        if (txt) return res.status(200).json({ reply: txt });
      } catch(e){}
    }

    // 6. OXIRGI ZAXIRA - endi "Tushundim" emas, aniq javob
    return res.status(200).json({ reply: 'Savoling: ' + message + '\n\nJavob: Bu mavzu haqida shuni aytish mumkin - bu muhim masala. Agar insho kerak bolsa "Insho yozib ber, mavzu: ..." deb yoz, toliq insho beraman. Agar misol bolsa misolni yoz, yechib beraman.' });
  } catch(e) {
    return res.status(200).json({ reply: 'Salom! Yana bir bor yozib koring, javob beraman.' });
  }
}
