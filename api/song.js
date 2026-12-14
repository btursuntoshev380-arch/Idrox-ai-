// IDROX AI - api/song.js - Qo'shiq generatori (bepul, kalitsiz ham ishlaydi)
export default async function handler(req,res){
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS') return res.status(200).end();
  try{
    const {message='', style='pop'} = req.body||{};
    let topic = (message||'').replace(/qo'shiq|qoshiq|song|yarat|yoz|musiqa|kuy|ber/gi,'').trim() || 'hayot';
    // So'zlar - mavzudan yasaladi, kalit bo'lsa Gemini yaxshilaydi
    let lyrics = `Nakarat:\n${topic} - yuragimda kuy,\n${topic} - har kuni men bilan.\n\n1-band:\nTong otadi, yo'lga chiqaman,\n${topic} haqida o'ylab yuraman.\nOrzularim osmonga yetadi,\nYuragimda umid yonadi.\n\nNakarat:\n${topic} - yuragimda kuy,\n${topic} - har kuni men bilan.`;
    try{
      if(process.env.GEMINI_API_KEY){
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:`"${topic}" mavzusida o'zbek tilida qisqa qo'shiq matni yoz. Faqat matn: 1-band + Nakarat. Qisqa, chiroyli bo'lsin.`}]}]})});
        const d = await r.json(); const t = d?.candidates?.[0]?.content?.parts?.[0]?.text;
        if(t && t.length>40) lyrics = t;
      }
    }catch{}
    // Kuy - mavzudan deterministik: pentatonika, 16 nota
    let h=0; for(const c of topic) h=(h*31 + c.charCodeAt(0))>>>0;
    const scale=[0,2,4,7,9,12,14,16]; const notes=[];
    let s=h;
    for(let i=0;i<16;i++){ s=(s*1103515245+12345)&0x7fffffff; const n=scale[s%scale.length]; notes.push([60+n, i%4===3?0.5:0.25]); }
    return res.status(200).json({lyrics, notes, topic, style});
  }catch(e){ return res.status(200).json({lyrics:'Xatolik bo\'ldi, qayta yozing.', notes:[], topic:'hayot'}); }
}
