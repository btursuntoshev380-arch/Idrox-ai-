# IDROX AI — kelishilgan loyiha talablari

## Brend
- Nomi: IDROX AI.
- Neon miya va aylana logotipi saqlanadi; qora yoki katakli fon ko‘rinmasligi uchun logo fayli shaffof PNG ko‘rinishiga keltirilgan.
- Asosiy ranglar: neon yashil `#00b84c`, pushti `#d600b2`, moviy `#35e9f5`.
- Gemini mobil ilovasidan foydalanish qulayligi va sahifa tuzilishi olinadi; IDROX AI nomi, logotipi va ranglari almashtirilmaydi.
- Katta markaziy logotip, fon rasmi va yengil neon yoritish.
- Oq rangli asosiy ko‘rinish; keyinchalik qora mavzu qo‘shilishi mumkin.

## Asosiy interfeys
- Chap yon menyu: Yangi chat, Kutubxona, Rejalashtirilgan, Talabalar, Yana, Chatlar tarixi, Sozlamalar.
- Bosh sahifada Chat va Vazifa rejimlari.
- Pastda bitta yozish maydoni, mikrofon va `+` menyusi.
- `+` menyusi: Suratlar, Kamera, Fayllar, Rasm yaratish, Video yaratish, Musiqa yaratish, Internet qidiruvi.
- AI javobining tagida ketma-ket: Copy, Like, Dislike, Ovoz chiqarish, Share, More. Bular rasm emas, bosiladigan tugmalar.
- AI rasm/video javobi chat ichida ko‘rinadi.
- “AI o‘rganish”, “Ijod qilish”, “G‘oyalar”, “Dasturlash” kabi bosh sahifa kartalari qo‘shilmaydi.

## Tillar
1. O‘zbek
2. Rus
3. Ingliz
4. Turk
5. Arab
6. Qozoq
7. Tojik

Interfeys tanlangan tilga o‘tadi. Backend foydalanuvchi tilini ham oladi va shu tilda javob berishni so‘raydi.

## Talabalar
Birinchi kurs talabalari uchun sodda, tushunarli o‘zbek tilida yordam. Ish tarkibi: mavzu, reja, kirish, asosiy qism, xulosa, foydalanilgan adabiyotlar. Insho, referat, mustaqil ish, yozma topshiriq, konspekt va ariza/xat turlari qo‘llab-quvvatlanishi kerak.

## Texnologiya
- GitHub — kod saqlash.
- Vercel Hobby — bepul hosting rejasi.
- Gemini API — asosiy chat modeli.
- `GEMINI_API_KEY` faqat Vercel Environment Variables’da saqlanadi.
- OpenRouter ixtiyoriy zaxira provayder.
- Pollinations public endpoint — rasm yaratish so‘rovi.
- Video alohida provayder API’sini talab qiladi.
- Cloudflare ushbu arxitekturada ishlatilmaydi.

## Hozirgi papkaning holati
- Asosiy chat, til tanlash, chat tarixi, Chat/Vazifa, Like/Dislike va API endpoint kodi mavjud.
- `background.png` eski asl fon fayli saqlangan Library’dan topilmagani sababli, avval ko‘rsatilgan oq-moviy-yashil-pushti gradient ko‘rinishga mos vaqtinchalik fon sifatida tayyorlandi.
- Musiqa, video provayderi va fayl mazmunini tahlil qilish hali to‘liq API bilan ulanmagan. Interfeysdagi tugma mavjudligi xizmat tayyor degani emas.
