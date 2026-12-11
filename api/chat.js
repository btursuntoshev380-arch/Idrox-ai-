
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Faqat POST so'rovi qabul qilinadi." });
  }

  const sendError = (status, message) =>
    res.status(status).json({ error: message });

  const readBody = () => {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); }
      catch { return null; }
    }
    return body && typeof body === "object" ? body : {};
  };

  const fetchJson = async (url, options, timeoutMs = 45000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      });
      let data;
      try { data = await response.json(); }
      catch { data = {}; }
      return { response, data };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const body = readBody();
    if (body === null) {
      return sendError(400, "So'rov JSON formatida emas.");
    }

    const message = String(
      body.message || body.prompt || body.text || ""
    ).trim();

    if (!message) return sendError(400, "Xabar bo'sh.");
    if (message.length > 20000) {
      return sendError(413, "Xabar juda uzun. Iltimos, qisqartiring.");
    }

    const language = String(body.lang || "uz").slice(0, 12);
    const mode = body.mode === "task" ? "task" : "chat";
    const rawHistory = Array.isArray(body.history)
      ? body.history.slice(-20) : [];
    const history = [];

    for (const item of rawHistory) {
      if (!item || !["user", "assistant", "model"].includes(item.role)) continue;

      const role = item.role === "model" ? "assistant" : item.role;
      const content = String(
        item.content || item.text || ""
      ).trim().slice(0, 12000);

      if (!content) continue;

      const previous = history[history.length - 1];

      if (previous && previous.role === role) {
        previous.content += "\n\n" + content;
      } else {
        history.push({ role, content });
      }
    }

    const last = history[history.length - 1];

    if (!last || last.role !== "user" || last.content !== message) {
      if (last && last.role === "user") {
        last.content += "\n\n" + message;
      } else {
        history.push({ role: "user", content: message });
      }
    }

    while (history.length && history[0].role !== "user") {
      history.shift();
    }

    const taskInstruction = mode === "task"
      ? "\nFoydalanuvchi Vazifa rejimida. Topshiriqni bosqichma-bosqich, tartibli va natijaga yo'naltirilgan holda bajar."
      : "";

    const systemText = `Sen IDROX AI nomli aqlli, bilimli va samimiy yordamchisan.
Foydalanuvchining savoliga to'g'ridan-to'g'ri javob ber.
Javob tilini foydalanuvchi yozgan tilga mosla; tanlangan interfeys tili: ${language}.
Oldingi suhbatni hisobga ol. Murakkab mavzularni sodda tushuntir. Bilmagan narsangni to'qima.
Javoblarni aniq, mazmunli va tushunarli yoz.${taskInstruction}`;

    const geminiKey = process.env.GEMINI_API_KEY;
    const geminiModel =
      process.env.GEMINI_MODEL || "gemini-3-flash-preview";

    const openRouterKey = process.env.OPENROUTER_API_KEY;
    const openRouterModel =
      process.env.OPENROUTER_MODEL || "openrouter/auto";

    // 1. ASOSIY MODEL: GEMINI 3
    if (geminiKey) {
      try {
        const geminiContents = history.map(item => ({
          role: item.role === "assistant" ? "model" : "user",
          parts: [{ text: item.content }]
        }));

        const geminiUrl =
          "https://generativelanguage.googleapis.com/v1beta/models/" +
          encodeURIComponent(geminiModel) +
          ":generateContent?key=" +
          encodeURIComponent(geminiKey);

        const { response, data } = await fetchJson(geminiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemText }]
            },
            contents: geminiContents,
            tools: [{ google_search: {} }],
            generationConfig: {
              temperature: 0.4,
              topP: 0.9,
              maxOutputTokens: 4096
            }
          })
        }, 45000);

        if (response.ok) {
          const candidate = data?.candidates?.[0];

          const reply = (candidate?.content?.parts || [])
            .map(part =>
              typeof part.text === "string" ? part.text : ""
            )
            .join("")
            .trim();

          if (reply) {
            const chunks =
              candidate?.groundingMetadata?.groundingChunks || [];

            const sources = chunks
              .map(chunk => chunk.web)
              .filter(web => web?.uri)
              .map(web => ({
                title: web.title || "Internet manbasi",
                url: web.uri
              }));

            const uniqueSources = [
              ...new Map(
                sources.map(source => [source.url, source])
              ).values()
            ];

            return res.status(200).json({
              reply,
              answer: reply,
              text: reply,
              sources: uniqueSources,
              searchUsed: uniqueSources.length > 0,
              model: geminiModel,
              provider: "gemini"
            });
          }

          console.error("Gemini bo'sh javob qaytardi.");
        } else {
          console.error(
            "Gemini xatosi:",
            response.status,
            data?.error?.message
          );
        }
      } catch (error) {
        console.error("Gemini ulanish xatosi:", error);
      }
    } else {
      console.error("GEMINI_API_KEY sozlanmagan.");
    }

    // 2. ZAXIRA MODEL: OPENROUTER
    if (openRouterKey) {
      try {
        const messages = [
          { role: "system", content: systemText },
          ...history.map(item => ({
            role: item.role,
            content: item.content
          }))
        ];

        const { response, data } = await fetchJson(
          "https://openrouter.ai/api/v1/chat/completions",
          {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${openRouterKey}`,
              "Content-Type": "application/json",
              "HTTP-Referer": "https://idrox-ai-ashen.vercel.app",
              "X-Title": "IDROX AI"
            },
            body: JSON.stringify({
              model: openRouterModel,
              messages,
              temperature: 0.4,
              max_tokens: 4096
            })
          },
          45000
        );

        if (response.ok) {
          const reply = String(
            data?.choices?.[0]?.message?.content || ""
          ).trim();

          if (reply) {
            return res.status(200).json({
              reply,
              answer: reply,
              text: reply,
              sources: [],
              searchUsed: false,
              model: openRouterModel,
              provider: "openrouter",
              fallback: true
            });
          }

          console.error("OpenRouter bo'sh javob qaytardi.");
        } else {
          const problem =
            data?.error?.message || `OpenRouter HTTP ${response.status}`;

          console.error("OpenRouter xatosi:", response.status, problem);

          if (response.status === 401 || response.status === 403) {
            return sendError(
              502,
              "OpenRouter API kaliti noto'g'ri yoki ruxsati yo'q."
            );
          }

          if (response.status === 402) {
            return sendError(
              502,
              "OpenRouter krediti yetarli emas. Hisobingizni tekshiring."
            );
          }

          if (response.status === 429) {
            return sendError(
              503,
              "Gemini ham, OpenRouter ham band yoki limitga yetgan."
            );
          }
        }
      } catch (error) {
        console.error("OpenRouter ulanish xatosi:", error);

        if (error?.name === "AbortError") {
          return sendError(
            504,
            "OpenRouter javobi uzoq davom etdi."
          );
        }
      }
    }

    if (!openRouterKey) {
      return sendError(
        503,
        "Gemini javob bermadi va OPENROUTER_API_KEY sozlanmagan."
      );
    }

    return sendError(
      503,
      "Gemini va OpenRouter javob bermadi. Vercel Logs'ni tekshiring."
    );

  } catch (error) {
    console.error("IDROX AI backend xatosi:", error);

    if (error?.name === "AbortError") {
      return sendError(504, "AI javobi uzoq davom etdi.");
    }

    return sendError(
      500,
      "Serverda ichki xatolik yuz berdi."
    );
  }
    }
