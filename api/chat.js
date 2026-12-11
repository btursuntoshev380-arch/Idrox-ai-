
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Faqat POST so'rovi qabul qilinadi." });
  }

  const sendError = (status, message) =>
    res.status(status).json({ error: message });

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";

    if (!apiKey) {
      return sendError(500, "GEMINI_API_KEY sozlanmagan. Vercel sozlamalarini tekshiring.");
    }

    let body = req.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        return sendError(400, "So'rov JSON formatida emas.");
      }
    }
    body = body && typeof body === "object" ? body : {};

    const message = String(body.message || body.prompt || body.text || "").trim();
    if (!message) return sendError(400, "Xabar bo'sh.");
    if (message.length > 20000) {
      return sendError(413, "Xabar juda uzun. Iltimos, qisqartiring.");
    }

    const language = String(body.lang || "uz").slice(0, 12);
    const mode = body.mode === "task" ? "task" : "chat";

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-20) : [];
    const contents = [];

    for (const item of rawHistory) {
      if (!item || !["user", "assistant", "model"].includes(item.role)) continue;

      const role = item.role === "assistant" ? "model" : item.role;
      const text = String(item.content || item.text || "").trim().slice(0, 12000);
      if (!text) continue;

      const previous = contents[contents.length - 1];

      if (previous && previous.role === role) {
        previous.parts[0].text += "\n\n" + text;
      } else {
        contents.push({ role, parts: [{ text }] });
      }
    }

    const last = contents[contents.length - 1];

    if (!last || last.role !== "user" || last.parts[0].text !== message) {
      if (last && last.role === "user") {
        last.parts[0].text += "\n\n" + message;
      } else {
        contents.push({ role: "user", parts: [{ text: message }] });
      }
    }

    if (contents[0]?.role === "model") contents.shift();

    const taskInstruction = mode === "task"
      ? "\nFoydalanuvchi Vazifa rejimida. Topshiriqni bosqichma-bosqich, tartibli va natijaga yo'naltirilgan holda bajar. Kerak bo'lsa reja va yakuniy natijani ber."
      : "";

    const systemInstruction = {
      parts: [{
        text: `Sen IDROX AI nomli aqlli, bilimli va samimiy yordamchisan.
Foydalanuvchining savoliga to'g'ridan-to'g'ri javob ber.
Javob tilini foydalanuvchi yozgan tilga mosla; tanlangan interfeys tili: ${language}.
Oldingi suhbatni hisobga ol. "Qisqartir" desa, oldingi javobni qisqartir.
Mavzuga aloqasiz gaplar va tayyor shablonlardan foydalanma.
Murakkab mavzularni sodda tushuntir. Bilmagan narsangni to'qima.
Google Search vositasi mavjud bo'lsa, dolzarb ma'lumot kerak bo'lgan savollarda undan foydalan.
Qidiruv natijasi yetarli bo'lmasa, buni ochiq ayt. Hech qachon manba yoki havolani to'qima.
Javoblarni aniq, mazmunli va tushunarli yoz.${taskInstruction}`
      }]
    };

    const url =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) +
      ":generateContent?key=" +
      encodeURIComponent(apiKey);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 85000);

    let response;

    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction,
          contents,
          tools: [{ google_search: {} }],
          generationConfig: {
            temperature: 0.4,
            topP: 0.9,
            maxOutputTokens: 4096
          }
        })
      });
    } finally {
      clearTimeout(timeout);
    }

    let data;

    try {
      data = await response.json();
    } catch {
      return sendError(502, "Gemini serveridan noto'g'ri javob keldi.");
    }

    if (!response.ok) {
      const providerMessage =
        data?.error?.message || "Gemini xizmatida xatolik.";

      console.error("Gemini API", response.status, providerMessage);

      const safeMessage =
        response.status === 401 || response.status === 403
          ? "Gemini API kaliti noto'g'ri yoki ruxsati yo'q. Vercel sozlamalarini tekshiring."
          : response.status === 429
            ? "Gemini so'rov limiti tugagan. Biroz kutib qayta urinib ko'ring."
            : response.status === 404
              ? "Tanlangan Gemini modeli topilmadi. GEMINI_MODEL qiymatini tekshiring."
              : "Gemini xizmati hozir javob bermadi. Birozdan keyin qayta urinib ko'ring.";

      return sendError(502, safeMessage);
    }

    const candidate = data?.candidates?.[0];

    const reply = (candidate?.content?.parts || [])
      .map(part => typeof part.text === "string" ? part.text : "")
      .join("")
      .trim();

    if (!reply) {
      const reason = candidate?.finishReason;
      console.warn("Gemini bo'sh javob qaytardi:", reason || "unknown");

      return sendError(
        502,
        reason === "SAFETY"
          ? "Bu so'rov xavfsizlik cheklovlari sababli bajarilmadi. Boshqacha so'rab ko'ring."
          : "Gemini bo'sh javob qaytardi. Qayta urinib ko'ring."
      );
    }

    const grounding = candidate?.groundingMetadata || {};

    const sources = (grounding.groundingChunks || [])
      .map(chunk => chunk.web)
      .filter(web => web && web.uri)
      .map(web => ({
        title: web.title || "Internet manbasi",
        url: web.uri
      }));

    const uniqueSources = [
      ...new Map(sources.map(source => [source.url, source])).values()
    ];

    return res.status(200).json({
      reply,
      answer: reply,
      text: reply,
      sources: uniqueSources,
      searchUsed: uniqueSources.length > 0,
      model
    });

  } catch (error) {
    console.error("IDROX AI backend xatosi:", error);

    if (error?.name === "AbortError") {
      return sendError(504, "Gemini javobi uzoq davom etdi. Qayta urinib ko'ring.");
    }

    return sendError(
      500,
      "Serverda ichki xatolik yuz berdi. Vercel Logs orqali tekshirish mumkin."
    );
  }
  }
  
