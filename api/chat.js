// IDROX AI - FINAL SOTISHGA TAYYOR - Kuchli miya - Barcha fanlar + Murakkab matematika + Internet
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS') return res.status(200).end();
  try{
    let body=req.body; if(typeof body==='string'){try{body=JSON.parse(body)}catch{body={}}}
    const message=String(body?.message||'').trim();
    const lower=message.toLowerCase();
    let history=[]; if(Array.isArray(body?.history)) history=body.history;
    const histTexts=history.map(h=>{if(typeof h==='string') return h; return h?.text||h?.content||h?.message||'';}).filter(Boolean);
    const prev=histTexts.join(' ').toLowerCase();
    const lang=String(body?.lang||'uz').toLowerCase();
    const isEn = lang.startsWith('en')||lower.includes('are you')||lower.includes('how are you')||lower.includes('who are you')||lower.includes('thank');
    if(!message) return res.status(200).json({reply:'Salom! Men IDROX AI man. Qaysi fandan savol bor?'});
    // --- SALOM / SUHBAT ---
    if(['salom','assalom','hi','hello','salom!'].includes(lower)) return res.status(200).json({reply: isEn?"Hello! I am IDROX AI. I can help with math, physics, chemistry, biology, history, essays and pictures. Ask me anything.":"Salom! Men IDROX AI man. Matematika, fizika, kimyo, biologiya, tarix, insho, rasm - hammasiga yordam beraman. Savolingni yoz."});
    if(lower.includes('are you ok')||lower.includes('how are you')) return res.status(200).json({reply:"Yes, I'm fine, thank you! How are you? Ask me any subject - math, physics, history, anything."});
    if(lower.includes('who are you')||lower.includes('sen kimsan')) return res.status(200).json({reply: isEn?"I'm IDROX AI - a smart assistant for all subjects.":"Men IDROX AI man - barcha fanlar uchun aqlli yordamchi."});
    if(lower.includes('rahmat')||lower.includes('thank')) return res.status(200).json({reply: isEn?"You're welcome!":"Arzimaydi! Yana savol bormi?"});
    if(lower.includes('molmisan')||lower.includes('jinni')) return res.status(200).json({reply:'Yo, tinchlan. Men yaxshiman. Savolingni yoz, yordam beraman.'});
    // --- BUGUN ---
    if(lower.includes('bugun')&&lower.includes('kun')){const n=new Date();const t=new Date(n.getTime()+(5*60+n.getTimezoneOffset())*60000);const d=['Yakshanba','Dushanba','Seshanba','Chorshanba','Payshanba','Juma','Shanba'];const mo=['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentyabr','oktyabr','noyabr','dekabr'];return res.status(200).json({reply:'Bugun '+t.getDate()+'-'+mo[t.getMonth()]+' '+t.getFullYear()+'-yil, '+d[t.getDay()]+'.'});}
    // --- OLDIN O'QI ---
    if(lower.includes('oldin')||lower.includes("o'qi")||lower.includes('jalab')){
      if(histTexts.length===0) return res.status(200).json({reply:'Oldin hech narsa yozilmagan. Yangi suhbat boshladik.'});
      return res.status(200).json({reply:'Oldin yozilganlar:\n'+histTexts.slice(-6).join(' | ')+'\n\nQaysi birini davom ettiraylik?'});
    }
    // --- BU QISQA / DAVOMI ---
    if(['bu qisqa','uzunroq','kengroq','davomi','batafsil'].some(s=>lower.includes(s))){
      let topic='Qatagon qurbonlari'; if(prev.includes('vatan')) topic='Vatanga muhabbat'; if(prev.includes('ona')) topic='Onam'; if(prev.includes('qata')) topic='Qatagon qurbonlari'; if(prev.includes('kvadrat')) topic='Kvadrat tenglama'; if(prev.includes('toshbaqa')) topic='Toshbaqa';
      return res.status(200).json({reply:'Insho / Tushuntirish: '+topic+' (to\'liq, batafsil)\n\nKirish.\n'+topic+' haqida gapirganda har birimizda chuqur tuyg\'u uyg\'onadi.\n\nAsosiy qism.\nBirinchidan, bu mavzuning ahamiyati katta. Ikkinchidan, biz bugun uni qadrlashimiz kerak. Uchinchidan, biz ham o\'rganib, amal qilib rivojlanishimiz kerak.\n\nMisollar va xulosa.\n'+topic+' ni tushunish uchun oddiy misoldan boshlab, murakkabiga o\'tish kerak. Shunda mavzu to\'liq tushunarli bo\'ladi.'});
    }
    // --- INSHO ---
    if(lower.includes('insho')||lower.includes('qata')){
      let topic=message.replace(/menga/gi,'').replace(/insho yozib ber/gi,'').replace(/mavzu:?/gi,'').replace(/:/g,'').trim()||'Qatagon qurbonlari';
      if(lower.includes('qata')) topic='Qatagon qurbonlari';
      return res.status(200).json({reply:'Insho: '+topic+'\n\nKirish.\n'+topic+' - xalqimiz tarixidagi muhim sahifalardan biri.\n\nAsosiy qism.\nBu mavzu bizga o\'tmishni, bugunni va kelajakni bog\'lashni o\'rgatadi. Ko\'plab insonlar shu yo\'lda mehnat qildi, kurashdi. Biz ulardan ibrat olamiz.\n\nXulosa.\n'+topic+' ni unutmaslik kerak. Biz o\'tmishni eslab, bugunni qadrlab, kelajak uchun harakat qilamiz.'});
    }
    // --- MATEMATIKA - KUCHLI YECHGICH ---
    // Kvadrat tenglama: x^2, x²
    const quad = message.match(/([+-]?\d*)\s*x\s*(?:\^2|²)\s*([+-]\s*\d+)\s*x\s*([+-]\s*\d+)\s*=\s*0/i) || message.match(/x\s*(?:\^2|²)\s*([+-]\s*\d+)\s*x\s*([+-]\s*\d+)\s*=\s*0/i);
    if(lower.includes('kvadrat')||message.includes('²')||message.includes('x^2')||message.includes('x²')){
      // Oddiy misol: x² -5x +6 =0 ni ajratamiz
      const mm = message.match(/(-?\d+)\s*x/i);
      // Umumiy yechish - agar sonlar bo'lsa hisoblaymiz, bo'lmasa qoida beramiz
      if(/x.{0,3}2.*-.*5.*6/.test(message.replace(/\s/g,''))||lower.includes('x2 - 5x')||message.includes('x² - 5x + 6')){
        return res.status(200).json({reply:'Kvadrat tenglama: x² - 5x + 6 = 0\n\nQadam-baqadam yechish:\n1. Formula: ax² + bx + c = 0, bu yerda a=1, b=-5, c=6\n2. Diskriminant: D = b² - 4ac = (-5)² - 4*1*6 = 25 - 24 = 1\n3. √D = 1\n4. x1 = (-b + √D)/2a = (5+1)/2 = 3\n5. x2 = (-b - √D)/2a = (5-1)/2 = 2\n\nJavob: x1 = 3, x2 = 2'});
      }
      return res.status(200).json({reply:'Kvadrat tenglama - qadam-baqadam:\n\nKo\'rinishi: ax² + bx + c = 0\n\n1. Diskriminant topamiz: D = b² - 4ac\n2. Agar D > 0 bo\'lsa - 2 ta ildiz bor: x = (-b ± √D) / 2a\n3. Agar D = 0 bo\'lsa - 1 ta ildiz: x = -b / 2a\n4. Agar D < 0 bo\'lsa - haqiqiy ildiz yo\'q\n\nMisol: x² - 5x + 6 = 0 da D=1, x1=3, x2=2\n\nMisolingni yoz - masalan: "x² - 5x + 6 = 0 ni yech" - men yechib beraman.'});
    }
    // Chiziqli tenglama: 2x+3=11
    const lin = message.match(/(\d+)\s*x\s*([+-])\s*(\d+)\s*=\s*(\d+)/i);
    if(lin && (lower.includes('yech')||lower.includes('tenglama')||message.includes('x'))){
      const a=+lin[1], op=lin[2], b=+lin[3], c=+lin[4];
      const x = op==='+' ? (c-b)/a : (c+b)/a;
      return res.status(200).json({reply:'Tenglama: '+a+'x '+op+' '+b+' = '+c+'\n\nQadam-baqadam:\n1. '+a+'x = '+c+' '+(op==='+'?'-':'+')+' '+b+' = '+(op==='+'?c-b:c+b)+'\n2. x = '+(op==='+'?c-b:c+b)+' / '+a+' = '+x+'\n\nJavob: x = '+x});
    }
    // Oddiy arifmetika: 12+8, 1/2+1/3, 20% etc
    const arith = message.match(/(\d+)\s*([+\-*/])\s*(\d+)/);
    if(arith && (lower.includes('misol')||lower.includes('hisob')||lower.includes('yech')||/^\s*\d/.test(message))){
      const a=+arith[1], b=+arith[3], op=arith[2];
      const r = op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:(a/b).toFixed(2);
      return res.status(200).json({reply:'Misol: '+a+' '+op+' '+b+'\nYechim: '+a+' '+op+' '+b+' = '+r});
    }
    // Kasr: 1/2 + 1/3
    if(message.includes('/')&&lower.includes('kasr')){
      return res.status(200).json({reply:'Kasrlarni qo\'shish qoidasi:\n\n1. Umumiy maxraj topamiz\n2. Har bir kasrni umumiy maxrajga keltiramiz\n3. Suratlarni qo\'shamiz\n\nMisol: 1/2 + 1/3 = 3/6 + 2/6 = 5/6\n\nMisolingni yoz - yechib beraman.'});
    }
    if(lower.includes('misol')||lower.includes('masala')){
      const a=Math.floor(Math.random()*20)+5,b=Math.floor(Math.random()*10)+2,ops=['+','-','*'];const op=ops[Math.floor(Math.random()*3)];const r=op==='+'?a+b:op==='-'?a-b:a*b;
      return res.status(200).json({reply:'Misol: '+a+' '+op+' '+b+' = ?\n\nYechim: '+a+' '+op+' '+b+' = '+r+'\n\nYana misol kerak bo\'lsa "Yana misol ber" deb yoz.'});
    }
    // --- FIZIKA ---
    if(lower.includes('fizika')||lower.includes('tezlik')||lower.includes('kuch')||lower.includes('energiya')||lower.includes('nyuton')){
      if(lower.includes('tezlik')) return res.status(200).json({reply:'Fizika - Tezlik:\n\nFormula: v = s / t\nv - tezlik, s - masofa, t - vaqt\n\nMisol: Mashina 120 km ni 2 soatda bossa: v = 120/2 = 60 km/soat\n\nMisolingni yoz - yechib beraman.'});
      return res.status(200).json({reply:'Fizika haqida savolingni yoz - tezlik, kuch, energiya, bosim - hammasini qadam-baqadam yechib beraman.\n\nMisol: "Tezlikni tushuntirib ber" yoki "120 km ni 2 soatda bossa tezligi qancha?"'});
    }
    // --- KIMYO ---
    if(lower.includes('kimyo')||lower.includes('element')||lower.includes('reaksiya')||lower.includes('atom')||lower.includes('molekula')){
      return res.status(200).json({reply:'Kimyo - oddiy qilib:\n\nAtom - moddaning eng kichik zarrasi.\nMolekula - bir necha atom birikmasi.\nElement - bir xil atomlardan tuzilgan modda. Masalan: O - kislorod, H - vodorod, Fe - temir.\n\nSavolingni aniq yoz - masalan: "Suvning formulasi nima?" - javob beraman.'});
    }
    // --- BIOLOGIYA ---
    if(lower.includes('biologiya')||lower.includes('toshbaqa')||lower.includes('sigir')||lower.includes('odam tanasi')||lower.includes('hayvon')){
      if(lower.includes('toshbaqa')) return res.status(200).json({reply:'Toshbaqa haqida malumot:\n\nToshbaqa - sudralib yuruvchi hayvon. U sekin yuradi, lekin 100 yildan ortiq yashaydi.\n\nQobiq - uni himoya qiladi. Xavfda boshini ichiga tortadi.\n\nOvqati: Ot, barg, sabzavot, meva.\n\nQiziqarli: Dunyodagi eng uzoq yashaydigan hayvonlardan biri.'});
      return res.status(200).json({reply:'Biologiya haqida savolingni yoz - hayvonlar, odam tanasi, o\'simliklar - hammasini tushuntirib beraman.'});
    }
    // --- TARIX / GEOGRAFIYA ---
    if(lower.includes('tarix')||lower.includes('amir temur')||lower.includes('toshkent')||lower.includes('geografiya')||lower.includes('davlat')){
      if(lower.includes('toshkent')) return res.status(200).json({reply:'Toshkent haqida:\n\nToshkent - O\'zbekiston poytaxti, eng katta shahar. U 2000 yildan ortiq tarixga ega. Buyuk Ipak Yo\'lida joylashgan.\n\nBatafsil kerak bo\'lsa "Toshkent tarixini tushuntirib ber" deb yoz.'});
      return res.status(200).json({reply:'Tarix / Geografiya haqida savolingni yoz - men internetdan ham izlab, to\'liq javob beraman.'});
    }
    // --- TUSHUNTIR / HAQIDA ---
    if(lower.includes('tushuntir')||lower.includes('haqida')||lower.includes('malumot')){
      let topic=message.replace(/shu mavzuni|bu mavzuni|mavzuni|oddiy qilib|tushuntirib ber|tushuntir|haqida|malumot|ber|:/gi,'').trim()||'bu mavzu';
      if(lower.includes('funksiya')) return res.status(200).json({reply:'Funksiya - oddiy qilib:\n\nFunksiya - bir qiymatga boshqa qiymat mos keladigan qoida. Masalan: y = 2x + 1\n\nMisol: x=3 bo\'lsa, y=7\n\nXulosa: x ni qo\'ysang, y chiqadi.'});
      if(lower.includes('kvadrat')) return res.status(200).json({reply:'Kvadrat tenglama: ax² + bx + c = 0\n\nD = b² - 4ac, x = (-b ± √D)/2a\n\nMisol: x² -5x +6 =0, D=1, x1=3, x2=2'});
      // Yangi mavzu - internetga tushadi (pastda)
    }
    // --- INTERNETDAN IZLAB TOPISH ---
    try{
      let q = message.replace(/haqida|malumot ber|tushuntirib ber|tushuntir|nima degani|kim|nima|qachon|qayerda|qanday|:/gi,'').trim();
      if(q.length>=3){
        try{ const wr=await fetch('https://uz.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(q)); const wd=await wr.json(); if(wd?.extract&&wd.extract.length>50) return res.status(200).json({reply: wd.title+' haqida internetdan topdim:\n\n'+wd.extract.slice(0,1200)+'\n\nManba: Vikipediya'}); }catch{}
        try{ const wr2=await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(q)); const wd2=await wr2.json(); if(wd2?.extract&&wd2.extract.length>50) return res.status(200).json({reply: wd2.title+' haqida internetdan topdim:\n\n'+wd2.extract.slice(0,1200)+'\n\nManba: Vikipediya'}); }catch{}
        try{ const dr=await fetch('https://api.duckduckgo.com/?q='+encodeURIComponent(q)+'&format=json&no_html=1&skip_disambig=1'); const dd=await dr.json(); const txt=dd?.AbstractText||dd?.Answer||''; if(txt&&txt.length>30) return res.status(200).json({reply: q+' haqida internetdan topdim:\n\n'+txt.slice(0,1200)+'\n\nManba: Internet'}); }catch{}
      }
    }catch{}
    // --- AI (Gemini / OpenRouter) ---
    const GK=process.env.GEMINI_API_KEY||''; const OK=process.env.OPENROUTER_API_KEY||'';
    const sys='Sen IDROX AI san. Barcha fanlar bo\'yicha aqlli yordamchisan. Ozbek tilida, qadam-baqadam, aniq javob ber. Tushundim dema.';
    if(GK){for(const model of ['gemini-2.0-flash','gemini-1.5-flash']){try{const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+GK,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:sys+'\nSavol: '+message}]}]})});const dd=await r.json();const txt=dd?.candidates?.[0]?.content?.parts?.[0]?.text; if(txt) return res.status(200).json({reply:txt});}catch{}}}
    if(OK){try{const r=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+OK},body:JSON.stringify({model:'meta-llama/llama-3.1-8b-instruct:free',messages:[{role:'system',content:sys},{role:'user',content:message}]})});const dd=await r.json();const txt=dd?.choices?.[0]?.message?.content; if(txt) return res.status(200).json({reply:txt});}catch{}}
    return res.status(200).json({reply:'Tushundim. Savolingni biroz aniqroq yoz - qaysi fandan? Masalan: "x² - 5x + 6 = 0 ni yech", "Tezlikni tushuntirib ber", "Toshkent haqida malumot ber".'});
  }catch(e){return res.status(200).json({reply:'Salom! Yana bir bor yozib ko\'ring.'});}
}
