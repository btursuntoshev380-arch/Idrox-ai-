
export default async function handler(req, res) {
  // CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Faqat POST so'rovi qabul qilinadi."
    });
  }

  try {
    const API_KEY = process.env.GEMINI_API_KEY;

    if (!API_KEY) {
      return res.status(500).json({
        error: "GEMINI_API_KEY sozlanmagan."
      });
    }

    const body = typeof req.body === "string"
      ? JSON.parse(req.body)
      : (req.body || {});

    const message = String(
      body.message || body.prompt || body.text || ""
    ).trim();

    if (!message) {
      return res.status(400).json({
        error: "Xabar bo'sh."
      });
    }

    // Suhbat tarixini tayyorlash
    const history = Array.isArray(body.history)
      ? body.history.slice(-12)
      : [];

    const contents = history
      .map(item => {
        const role =
          item.role === "assistant" || item.role === "model"
            ? "model"
            : "user";

        const text = String(
          item.content || item.text || item.message || ""
        ).trim();

        if (!text) return null;

        return {
          role,
          parts: [{ text }]
        };
      })
      .filter(Boolean);

    // Hozirgi savol
    contents.push({
      role: "user",
      parts: [{ text: message }]
    });

    const model =
      process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(API_KEY)}`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text:
              "Sen IDROX AI nomli aqlli yordamchisan. " +
              "Foydalanuvchiga uning tilida javob ber. " +
              "Savolni diqqat bilan tushun. " +
              "Aniq, tushunarli va batafsil javob ber. " +
              "Keraksiz umumiy gaplarni yozma. " +
              "Bilmagan ma'lumotingni to'qib chiqarma. " +
              "Agar internet qidiruvi kerak bo'lsa, Google Search orqali tekshir. " +
              "Muhim faktlarni ishonchli manbalarga asosla."
          }]
        },

        contents,

        tools: [
          {
            google_search: {}
          }
        ],

        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 8192
        }
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error:
          data?.error?.message ||
          "Gemini xizmatida xatolik yuz berdi."
      });
    }

    const candidate = data.candidates?.[0];

    const reply = candidate?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: "AI javob qaytarmadi. Qayta urinib ko'ring."
      });
    }

    // Google Search manbalari
    const chunks =
      candidate?.groundingMetadata?.groundingChunks || [];

    const sources = chunks
      .map(item => item.web)
      .filter(item => item?.uri)
      .map(item => ({
        title: item.title || "Manba",
        url: item.uri
      }));

    return res.status(200).json({
      reply,
      answer: reply,
      text: reply,
      sources
    });

  } catch (error) {
    console.error("IDROX AI:", error);

    return res.status(500).json({
      error: "Server xatosi: " + error.message
    });
  }
}
