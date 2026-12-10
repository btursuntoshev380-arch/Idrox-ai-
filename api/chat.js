export default async function handler(req, res) {

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Faqat POST so‘rovi qabul qilinadi"
    });
  }

  try {
    const API_KEY = process.env.GEMINI_API_KEY;

    if (!API_KEY) {
      return res.status(500).json({
        error: "GEMINI_API_KEY sozlanmagan"
      });
    }

    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body)
        : req.body || {};

    const message = String(
      body.message || body.prompt || body.text || ""
    ).trim();

    if (!message) {
      return res.status(400).json({
        error: "Xabar bo‘sh"
      });
    }

    // Suhbat tarixini tayyorlash
    const history = Array.isArray(body.history)
      ? body.history
      : [];

    const contents = history
      .slice(-12)
      .map((item) => ({
        role:
          item.role === "assistant" ||
          item.role === "model"
            ? "model"
            : "user",
        parts: [{
          text: String(
            item.content || item.text || ""
          )
        }]
      }))
      .filter((item) => item.parts[0].text.trim());

    // Joriy xabarni qo‘shish
    contents.push({
      role: "user",
      parts: [{ text: message }]
    });

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent +
        encodeURIComponent(API_KEY),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text:
                "Sen IDROX AI nomli aqlli yordamchisan. " +
                "Foydalanuvchiga o‘zbek tilida, tushunarli, " +
                "aniq va foydali javob ber. Savol qaysi tilda " +
                "berilsa, o‘sha tilda javob ber."
            }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 4096
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Gemini API error:", data);

      return res.status(response.status).json({
        error:
          data.error?.message ||
          "Gemini xizmatida xatolik yuz berdi"
      });
    }

    const answer =
      data.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || "")
        .join("")
        .trim();

    if (!answer) {
      return res.status(502).json({
        error: "AI javob qaytarmadi"
      });
    }

    return res.status(200).json({
      reply: answer,
      answer: answer
    });

  } catch (error) {
    console.error("IDROX AI error:", error);

    return res.status(500).json({
      error: "Serverda xatolik yuz berdi"
    });
  }
}
