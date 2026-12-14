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

  const fetchJson = async (url, options, timeoutMs = 28000) => {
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

  const parseDataUrl = (dataUrl) => {
    if (typeof dataUrl !== "string") return null;
    const match = dataUrl.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) return null;
    return { mimeType: match[1], data: match[2] };
  };

  const detectIntent = (text = "", mode = "chat", hasImages = false, hasFiles = false) => {
    const t = String(text || "").trim();
    if (hasImages) return "vision";
    if (hasFiles) return "file_analysis";
    if (
      mode === "music" ||
      /^(musiqa\s*va\s*qo‘shiq\s*matni\s*yaratish|qo‘shiq\s*yarat|musiqa\s*yarat)/i.test(t) ||
      /\b(qo‘shiq|qushiq|musiqa|she‘r|sher)\s+(yarat|yaratib|yoz|yozib|tayyorla)\b/i.test(t)
    ) {
      return "music";
    }
    if (
      /^(rasm\s*(yaratish|chiz(ish)?)|image\s*:)/i.test(t) ||
      /\b(rasmini|rasmni|rasm)\s+(chiz|chizib|yarat|yaratib|tasvirla)\b/i.test(t)
    ) {
      return "image";
    }
    if (/\b(xato|xatoni|tuzat|imlo|grammatika|kodni\s*tuzat|bug)\b/i.test(t)) {
      return "fix_errors";
    }
    if (
      mode === "task" ||
      /\b(reja|konspekt|insho|referat|test|vazifa|dastur|kod|sayt|bot|funksiya)\b/i.test(t)
    ) {
      return "task_or_code";
    }
    return "conversation";
  };

  const getIntentInstruction = (intent) => {
    switch (intent) {
      case "music":
        return "\nFoydalanuvchi qo‘shiq matni, she’r yoki musiqa g‘oyasi so‘rayapti. Mavzuning ruhini chuqur ochib beradigan, qofiyali, jonli va takrorlanmaydigan matn yoz; [Verse], [Chorus] qismlarini aniq ajrat va oxirida STYLE: satrini ber.";
      case "fix_errors":
        return "\nFoydalanuvchi matn, kod yoki misoldagi xatolarni tuzatishni so‘rayapti. Avval xatolarni aniq ko‘rsat, sababini tushuntir, keyin to‘liq tuzatilgan yakuniy variantni ber.";
      case "task_or_code":
        return "\nFoydalanuvchi amaliy vazifa, o‘quv materiali yoki kod so‘rayapti. Quruq nazariya o‘rniga aniq, ishlaydigan, bosqichma-bosqich va foydali natija ber.";
      case "vision":
        return "\nFoydalanuvchi rasm yoki skreenshot yubordi. Undagi har bir muhim detal, matn, interfeys yoki xatoni aniq ko‘rib, amaliy yechim taklif qil.";
      case "file_analysis":
        return "\nFoydalanuvchi fayl biriktirdi. Fayl mazmunini tahlil qilib, eng muhim nuqtalar va foydali xulosalarni ber.";
      default:
        return "\nSuhbat ohangini tabiiy, samimiy va mazmunli tut. 'Xabaringiz qabul qilindi' kabi quruq shablon iboralarni aslo ishlatma; fikrni davom ettir, savolga mazmunli javob ber yoki foydali davom taklif qil.";
    }
  };

  try {
    const body = readBody();
    if (body === null) {
      return sendError(400, "So'rov JSON formatida emas.");
    }

    const message = String(
      body.userMessage || body.message || body.prompt || body.text || ""
    ).trim();

    const images = Array.isArray(body.images)
      ? body.images.filter(Boolean).slice(0, 4)
      : (body.image ? [body.image] : []);

    const filesInfo = Array.isArray(body.files) ? body.files.slice(0, 5) : [];
    const filesContext = filesInfo
      .map(f => {
        const head = `[Fayl: ${f?.name || "fayl"} (${f?.type || "noma'lum"})]`;
        return f?.preview ? `${head}\nMazmuni:\n${String(f.preview).slice(0, 2500)}` : head;
      })
      .join("\n\n");

    const combinedUserPrompt = [message, filesContext].filter(Boolean).join("\n\n").trim();

    if (!combinedUserPrompt && !images.length) {
      return sendError(400, "Xabar yoki fayl bo'sh.");
    }
    if (combinedUserPrompt.length > 24000) {
      return sendError(413, "Xabar juda uzun. Iltimos, qisqartiring.");
    }

    const language = String(body.lang || "uz").slice(0, 12);
    const mode = body.mode === "task" ? "task" : (body.mode === "music" ? "music" : "chat");

    const rawHistory = Array.isArray(body.history)
      ? body.history.slice(-24)
      : (Array.isArray(body.messages) ? body.messages.slice(-24) : []);

    const history = [];

    for (const item of rawHistory) {
      if (!item || !["user", "assistant", "model"].includes(item.role)) continue;

      const role = item.role === "model" ? "assistant" : item.role;
      let content = "";
      if (typeof item.content === "string") {
        content = item.content;
      } else if (Array.isArray(item.content)) {
        content = item.content
          .map(part => (typeof part === "string" ? part : (part?.text || "")))
          .filter(Boolean)
          .join("\n");
      } else {
        content = item.text || "";
      }

      content = String(content).trim().slice(0, 12000);
      if (!content) continue;

      const previous = history[history.length - 1];
      if (previous && previous.role === role) {
        previous.content += "\n\n" + content;
      } else {
        history.push({ role, content });
      }
    }

    const effectiveCurrentText = combinedUserPrompt || "Ushbu rasm/skreenshotni batafsil tahlil qil.";
    const last = history[history.length - 1];

    if (!last || last.role !== "user" || last.content !== effectiveCurrentText) {
      if (last && last.role === "user") {
        if (!last.content.includes(effectiveCurrentText)) {
          last.content += "\n\n" + effectiveCurrentText;
        }
      } else {
        history.push({ role: "user", content: effectiveCurrentText });
      }
    }

    while (history.length && history[0].role !== "user") {
      history.shift();
    }

    const intent = detectIntent(
      effectiveCurrentText,
      mode,
      images.length > 0,
      filesInfo.length > 0
    );
    const intentInstruction = getIntentInstruction(intent);
    const temperature =
      typeof body.temperature === "number"
        ? Math.max(0.1, Math.min(1.2, body.temperature))
        : (intent === "music" ? 0.85 : intent === "fix_errors" ? 0.25 : 0.45);

    const systemText = `Sen IDROX AI nomli kuchli, aqlli, aniq va samimiy yordamchisan.
Qoidalar:
1. Foydalanuvchining savoliga to'g'ridan-to'g'ri, chuqur va foydali javob ber.
2. Agar foydalanuvchi kod, dastur yoki fayl yaratishni so'rasa — umumiy gaplar emas, to'liq ishlaydigan, tayyor kod yoki hujjat yoz (zarur bo'lsa kod blokida \`\`\`til ... \`\`\` ko'rinishida ber).
3. Agar foydalanuvchi matn, kod yoki misoldagi xatoni tuzatishni so'rasa — avval xatoni aniq ko'rsat, keyin to'liq tuzatilgan yakuniy variantni yoz.
4. Agar skreenshot yoki rasm yuborilsa — undagi matn, kod, xatolar yoki mazmunni diqqat bilan o'qib, aniq tahlil va yechim ber.
5. Javob tilini foydalanuvchi yozgan tilga mosla; tanlangan interfeys tili: ${language}.
6. Suhbat tarixini eslab, izchil javob ber. Bilmagan narsani to'qima.${intentInstruction}`;

    const geminiKey = process.env.GEMINI_API_KEY;
    const geminiModel = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    const openRouterKey = process.env.OPENROUTER_API_KEY;
    const openRouterModel = process.env.OPENROUTER_MODEL || "openrouter/auto";

    const parsedImages = images.map(parseDataUrl).filter(Boolean);

    // 1. ASOSIY MODEL: GEMINI (Vision + Text + Grounding)
    if (geminiKey) {
      try {
        const geminiContents = history.map((item, idx) => {
          const isLatestUser = idx === history.length - 1 && item.role === "user";
          const parts = [{ text: item.content }];
          if (isLatestUser && parsedImages.length) {
            for (const img of parsedImages) {
              parts.push({
                inlineData: {
                  mimeType: img.mimeType,
                  data: img.data
                }
              });
            }
          }
          return {
            role: item.role === "assistant" ? "model" : "user",
            parts
          };
        });

        const geminiUrl =
          "https://generativelanguage.googleapis.com/v1beta/models/" +
          encodeURIComponent(geminiModel) +
          ":generateContent?key=" +
          encodeURIComponent(geminiKey);

        const requestPayload = {
          systemInstruction: {
            parts: [{ text: systemText }]
          },
          contents: geminiContents,
          generationConfig: {
            temperature,
            topP: 0.92,
            maxOutputTokens: 4096
          }
        };

        if (!parsedImages.length) {
          requestPayload.tools = [{ google_search: {} }];
        }

        const { response, data } = await fetchJson(geminiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestPayload)
        }, 26000);

        if (response.ok) {
          const candidate = data?.candidates?.[0];
          const reply = (candidate?.content?.parts || [])
            .map(part => (typeof part.text === "string" ? part.text : ""))
            .join("")
            .trim();

          if (reply) {
            const chunks = candidate?.groundingMetadata?.groundingChunks || [];
            const sources = chunks
              .map(chunk => chunk.web)
              .filter(web => web?.uri)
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
              intent,
              sources: uniqueSources,
              searchUsed: uniqueSources.length > 0,
              model: geminiModel,
              provider: "gemini"
            });
          }
        } else {
          console.error("Gemini xatosi:", response.status, data?.error?.message);
        }
      } catch (error) {
        console.error("Gemini ulanish xatosi:", error?.message || error);
      }
    }

    // 2. ZAXIRA MODEL: OPENROUTER
    if (openRouterKey) {
      try {
        const formattedHistory = history.map((item, idx) => {
          const isLatestUser = idx === history.length - 1 && item.role === "user";
          if (isLatestUser && images.length) {
            return {
              role: item.role,
              content: [
                { type: "text", text: item.content },
                ...images.slice(0, 2).map(url => ({
                  type: "image_url",
                  image_url: { url }
                }))
              ]
            };
          }
          return {
            role: item.role,
            content: item.content
          };
        });

        const messages = [
          { role: "system", content: systemText },
          ...formattedHistory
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
              temperature,
              max_tokens: 4096
            })
          },
          26000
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
              intent,
              sources: [],
              searchUsed: false,
              model: openRouterModel,
              provider: "openrouter",
              fallback: true
            });
          }
        } else {
          const problem = data?.error?.message || `OpenRouter HTTP ${response.status}`;
          console.error("OpenRouter xatosi:", response.status, problem);
        }
      } catch (error) {
        console.error("OpenRouter ulanish xatosi:", error?.message || error);
      }
    }

    if (!geminiKey && !openRouterKey) {
      return sendError(
        503,
        "Serverda GEMINI_API_KEY yoki OPENROUTER_API_KEY sozlanmagan."
      );
    }

    return sendError(
      503,
      "AI modellari vaqtincha javob bermadi. Qayta urinib ko'ring."
    );
  } catch (error) {
    console.error("IDROX AI backend xatosi:", error);
    if (error?.name === "AbortError") {
      return sendError(504, "AI javobi uzoq davom etdi.");
    }
    return sendError(500, "Serverda ichki xatolik yuz berdi.");
  }
}
