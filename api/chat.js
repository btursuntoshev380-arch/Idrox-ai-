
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

    const history = Array.isArray(body.history)
      ? body.history.slice(-12)
      : [];

    const systemPrompt = `
Sen IDROX AI nomli aqlli yordamchisan.

Qoidalar:
1. Foydalanuvchiga uning tilida javob ber.
2. Savolni to'g'ri tushun va aniq javob ber.
3. Keraksiz umumiy gaplarni yozma.
4. Bilmagan ma'lumotingni to'qib chiqarma.
5. Matematik masalalarni bosqichma-bosqich yech.
6. Dasturlash savollarida ishlaydigan kod ber.
7. Dolzarb ma'lumotlarda internet qidiruvidan foydalan.
8. Muhim faktlar uchun manbalarni ko'rsat.
9. Javobni tushunarli va tartibli yoz.
`;

    const geminiKey = process.env.GEMINI_API_KEY;
    const openRouterKey = process.env.OPENROUTER_API_KEY;

    const geminiModel =
      process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

    const openRouterModel =
      process.env.OPENROUTER_MODEL || "openrouter/auto:online";

    const contents = history
      .map(item => {
        const role =
          item.role === "assistant" ||
          item.role === "model"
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

    contents.push({
      role: "user",
      parts: [{ text: message }]
    });

    const messages = [
      { role: "system", content: systemPrompt },
      ...history.map(item => ({
        role:
          item.role === "assistant" ||
          item.role === "model"
            ? "assistant"
            : "user",
        content: String(
          item.content || item.text || item.message || ""
        ).trim()
      })).filter(item => item.content),
      { role: "user", content: message }
    ];

    let geminiError = "Gemini kaliti sozlanmagan.";

    // 1. AVVAL GEMINI
    if (geminiKey) {
      try {
        const url =
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`;

        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }]
            },
            contents,
            tools: [
              { google_search: {} }
            ],
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 8192
            }
          }),
          signal: AbortSignal.timeout(18000)
        });

        const data = await response.json();

        if (!response.ok) {
          geminiError =
            data?.error?.message ||
            `Gemini HTTP ${response.status}`;
          throw new Error(geminiError);
        }

        const candidate = data.candidates?.[0];

        const reply = candidate?.content?.parts
          ?.map(part => part.text || "")
          .join("")
          .trim();

        if (!reply) {
          throw new Error("Gemini javob qaytarmadi.");
        }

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
          sources,
          provider: "Gemini"
        });

      } catch (error) {
        geminiError = error.message || "Gemini xatosi";
        console.error("Gemini xatosi:", geminiError);
      }
    }

    // 2. GEMINI ISHLAMASA OPENROUTER
    if (openRouterKey) {
      try {
        const response = await fetch(
          "https://openrouter.ai/api/v1/chat/completions",
          {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${openRouterKey}`,
              "Content-Type": "application/json",
              "HTTP-Referer":
                "https://idrox-ai-ashen.vercel.app",
              "X-Title": "IDROX AI"
            },
            body: JSON.stringify({
              model: openRouterModel,
              messages,
              temperature: 0.7,
              max_tokens: 8192
            }),
            signal: AbortSignal.timeout(18000)
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data?.error?.message ||
            `OpenRouter HTTP ${response.status}`
          );
        }

        const reply =
          data.choices?.[0]?.message?.content;

        const answer = Array.isArray(reply)
          ? reply.map(part => part.text || "").join("")
          : String(reply || "");

        if (!answer.trim()) {
          throw new Error("OpenRouter javob qaytarmadi.");
        }

        const sources = Array.isArray(data.citations)
          ? data.citations.map(url => ({
              title: "Internet manbasi",
              url
            }))
          : [];

        return res.status(200).json({
          reply: answer.trim(),
          answer: answer.trim(),
          text: answer.trim(),
          sources,
          provider: "OpenRouter"
        });

      } catch (error) {
        console.error(
          "OpenRouter xatosi:",
          error.message
        );

        return res.status(503).json({
          error:
            "Gemini va OpenRouter hozir javob bera olmadi. " +
            "Gemini: " + geminiError +
            " | OpenRouter: " + error.message
        });
      }
    }

    return res.status(503).json({
      error:
        "AI xizmatlari sozlanmagan yoki ishlamayapti. " +
        "GEMINI_API_KEY va OPENROUTER_API_KEY ni tekshiring. " +
        geminiError
    });

  } catch (error) {
    console.error("IDROX AI server xatosi:", error);

    return res.status(500).json({
      error: "Server xatosi: " + error.message
    });
  }
}
  
