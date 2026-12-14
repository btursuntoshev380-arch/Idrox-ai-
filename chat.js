export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Faqat POST so'rovi qabul qilinadi." });
  }

  const readBody = () => {
    let body = req.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        return null;
      }
    }
    return body && typeof body === "object" ? body : {};
  };

  const fetchJson = async (url, options, timeoutMs = 10000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      });
      let data = {};
      try {
        data = await response.json();
      } catch {
        data = {};
      }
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

  const searchTavily = async (query, apiKey, timeoutMs = 7500) => {
    if (!apiKey || !query) return [];
    const trimmedQuery = String(query).trim().slice(0, 380);
    if (!trimmedQuery) return [];
    try {
      const { response, data } = await fetchJson(
        "https://api.tavily.com/search",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: apiKey,
            query: trimmedQuery,
            search_depth: "basic",
            max_results: 5,
            include_answer: false
          })
        },
        timeoutMs
      );
      if (!response.ok || !Array.isArray(data?.results)) return [];
      return data.results
        .filter((r) => r && r.url)
        .map((r) => ({
          title: String(r.title || "Tavily manbasi").trim(),
          url: String(r.url).trim(),
          snippet: String(r.content || "").replace(/\s+/g, " ").trim().slice(0, 360)
        }));
    } catch {
      return [];
    }
  };

  const formatTavilyFallbackReply = (queryText, sources) => {
    const lines = [
      `Asosiy AI modellarga ulanishda vaqtinchalik uzilish kuzatildi, lekin Tavily qidiruvi orqali "${queryText.slice(0, 120)}" bo‘yicha quyidagi manbalar topildi:`,
      ""
    ];
    sources.slice(0, 4).forEach((s, idx) => {
      lines.push(`${idx + 1}. **${s.title}**`);
      if (s.snippet) lines.push(`   ${s.snippet}`);
      lines.push(`   Manba: ${s.url}`);
      lines.push("");
    });
    return lines.join("\n").trim();
  };

  const detectIntent = (text = "", mode = "chat", hasImages = false, hasFiles = false) => {
    const t = String(text || "").trim();
    if (hasImages) return "vision";
    if (hasFiles) return "file_analysis";
    if (
      mode === "music" ||
      /^(musiqa\s*va\s*qo‘shiq\s*matni\s*yaratish|qo‘shiq\s*yarat|musiqa\s*yarat)/i.test(t) ||
      /\b(qo‘shiq|qushiq|musiqa)\s+(yarat|yaratib|yoz|yozib|tayyorla)\b/i.test(t)
    ) {
      return "music";
    }
    if (
      /\b(she‘r|she'r|sher|sh’er|sh'er|qofiya|misra|bayt|to‘rtlik|tortlik)\b/i.test(t) ||
      /^(sher|she‘r|she'r)\s+(yoz|yarat|to‘qi|tuqi)/i.test(t)
    ) {
      return "poetry";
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
        return "\nFoydalanuvchi qo‘shiq matni va musiqa g‘oyasi so‘rayapti. Mavzuning ruhini aniq va ta’sirli ochib beradigan, qofiyali, jonli va takrorlanmaydigan matn yoz; [Verse], [Chorus] qismlarini ajrat va oxirida STYLE: satrini ber.";
      case "poetry":
        return "\nFoydalanuvchi she’r so‘rayapti. Mavzu hazil/satira bo‘lsa — o‘tkir va tabiiy, jiddiy bo‘lsa — mazmunli va ravon qofiyali she’r yoz. Ortig‘cha savol yoki menyu qo‘shma.";
      case "fix_errors":
        return "\nFoydalanuvchi xatolarni tuzatishni so‘rayapti. Avval xatolarni va sababini aniq ko‘rsat, keyin to‘liq tuzatilgan yakuniy variantni ber.";
      case "task_or_code":
        return "\nFoydalanuvchi amaliy vazifa, o‘quv materiali yoki kod so‘rayapti. Quruq gap o‘rniga aniq, ishlaydigan, tayyor natija ber.";
      case "vision":
        return "\nFoydalanuvchi rasm yoki skreenshot yubordi. Undagi matn, kod, interfeys yoki xatolarni aniq ko‘rib, amaliy yechim ber.";
      case "file_analysis":
        return "\nFoydalanuvchi fayl yubordi. Mazmunini tahlil qilib, eng muhim nuqtalar va xulosalarni ber.";
      default:
        return "\nSavolga to‘g‘ridan-to‘g‘ri, aniq va mazmunli javob ber. Robotona '1, 2, 3 tanlang' menyularini ishlatma.";
    }
  };

  try {
    const body = readBody();
    if (body === null) {
      return res.status(400).json({ error: "So'rov JSON formatida emas." });
    }

    const message = String(
      body.userMessage || body.message || body.prompt || body.text || ""
    ).trim();

    const images = Array.isArray(body.images)
      ? body.images.filter(Boolean).slice(0, 4)
      : (body.image ? [body.image] : []);

    const filesInfo = Array.isArray(body.files) ? body.files.slice(0, 5) : [];
    const filesContext = filesInfo
      .map((f) => {
        const head = `[Fayl: ${f?.name || "fayl"} (${f?.type || "noma'lum"})]`;
        return f?.preview ? `${head}\nMazmuni:\n${String(f.preview).slice(0, 2500)}` : head;
      })
      .join("\n\n");

    const combinedUserPrompt = [message, filesContext].filter(Boolean).join("\n\n").trim();

    if (!combinedUserPrompt && !images.length) {
      return res.status(400).json({ error: "Xabar yoki fayl bo'sh." });
    }
    if (combinedUserPrompt.length > 24000) {
      return res.status(413).json({ error: "Xabar juda uzun. Iltimos, qisqartiring." });
    }

    const language = String(body.lang || "uz").slice(0, 12);
    const mode = body.mode === "task" ? "task" : (body.mode === "music" ? "music" : "chat");

    const rawHistory = Array.isArray(body.history)
      ? body.history.slice(-20)
      : (Array.isArray(body.messages) ? body.messages.slice(-20) : []);

    const history = [];
    for (const item of rawHistory) {
      if (!item || !["user", "assistant", "model"].includes(item.role)) continue;
      const role = item.role === "model" ? "assistant" : item.role;
      let content = "";
      if (typeof item.content === "string") {
        content = item.content;
      } else if (Array.isArray(item.content)) {
        content = item.content
          .map((part) => (typeof part === "string" ? part : (part?.text || "")))
          .filter(Boolean)
          .join("\n");
      } else {
        content = item.text || "";
      }
      content = String(content).trim().slice(0, 10000);
      if (!content) continue;

      const prev = history[history.length - 1];
      if (prev && prev.role === role) {
        prev.content += "\n\n" + content;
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

    const parsedImages = images.map(parseDataUrl).filter(Boolean);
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
        : (intent === "music" || intent === "poetry" ? 0.85 : intent === "fix_errors" ? 0.25 : 0.45);

    const systemText = `Sen IDROX AI (Neon Miya) yordamchisisan.
Qoidalar:
1. Foydalanuvchining savoliga to'g'ridan-to'g'ri, aniq va mazmunli javob ber.
2. Kod, dastur yoki hujjat so'ralsa — to'liq ishlaydigan, tayyor kod yoki matn yoz.
3. Xato tuzatish so'ralsa — avval xato va sababini ko'rsat, keyin to'liq to'g'rilangan variantni ber.
4. Rasm/skreenshot yuborilsa — undagi ma'lumot, kod yoki muammoni tahlil qilib aniq yechim ber.
5. Javob tilini foydalanuvchi yozgan tilga mosla; tanlangan til: ${language}.
6. Suhbat tarixini hisobga ol va bilmagan narsani to'qima.${intentInstruction}`;

    const tavilyKey = process.env.TAVILY_API_KEY;
    const shouldEnrichWithTavily =
      Boolean(tavilyKey) &&
      !parsedImages.length &&
      intent !== "poetry" &&
      intent !== "music" &&
      intent !== "fix_errors";

    let tavilySources = [];
    let tavilyContext = "";
    if (shouldEnrichWithTavily) {
      tavilySources = await searchTavily(effectiveCurrentText, tavilyKey, 7000);
      if (tavilySources.length) {
        tavilyContext =
          "\n\nTAVILY QIDIRUV NATIJALARI (agar savol dolzarb yoki faktik bo‘lsa, shu manbalarga tayaning va manba havolasini bering):\n" +
          tavilySources
            .map((s, i) => `${i + 1}. ${s.title} (${s.url}) — ${s.snippet}`)
            .join("\n");
      }
    }

    const enrichedSystemText = systemText + tavilyContext;

    const geminiKey = process.env.GEMINI_API_KEY;
    const geminiModels = [
      process.env.GEMINI_MODEL || "gemini-2.5-flash",
      "gemini-2.5-flash-lite"
    ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

    const openRouterKey = process.env.OPENROUTER_API_KEY;
    const openRouterModels = [
      process.env.OPENROUTER_MODEL || "openrouter/free",
      "openrouter/auto"
    ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

    const diagnostics = [];

    if (geminiKey) {
      for (const gModel of geminiModels) {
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
            encodeURIComponent(gModel) +
            ":generateContent?key=" +
            encodeURIComponent(geminiKey);

          const requestPayload = {
            systemInstruction: { parts: [{ text: enrichedSystemText }] },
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

          const { response, data } = await fetchJson(
            geminiUrl,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(requestPayload)
            },
            9500
          );

          if (response.ok) {
            const candidate = data?.candidates?.[0];
            const reply = (candidate?.content?.parts || [])
              .map((part) => (typeof part.text === "string" ? part.text : ""))
              .join("")
              .trim();

            if (reply) {
              const chunks = candidate?.groundingMetadata?.groundingChunks || [];
              const gSources = chunks
                .map((chunk) => chunk.web)
                .filter((web) => web?.uri)
                .map((web) => ({
                  title: web.title || "Internet manbasi",
                  url: web.uri
                }));
              const mergedSources = [...gSources, ...tavilySources.map(({ title, url }) => ({ title, url }))];
              const uniqueSources = [...new Map(mergedSources.map((s) => [s.url, s])).values()];

              return res.status(200).json({
                reply,
                answer: reply,
                text: reply,
                intent,
                sources: uniqueSources,
                searchUsed: uniqueSources.length > 0,
                model: gModel,
                provider: "gemini-neon"
              });
            }
            diagnostics.push(`${gModel}: bo'sh javob`);
          } else {
            diagnostics.push(`${gModel} (${response.status}): ${data?.error?.message || "xato"}`);
          }
        } catch (error) {
          diagnostics.push(`${gModel}: ${error?.name === "AbortError" ? "vaqt tugadi" : (error?.message || "ulanish xatosi")}`);
        }
      }
    } else {
      diagnostics.push("GEMINI_API_KEY sozlanmagan");
    }

    if (openRouterKey) {
      for (const orModel of openRouterModels) {
        try {
          const formattedHistory = history.map((item, idx) => {
            const isLatestUser = idx === history.length - 1 && item.role === "user";
            if (isLatestUser && images.length) {
              return {
                role: item.role,
                content: [
                  { type: "text", text: item.content },
                  ...images.slice(0, 2).map((url) => ({ type: "image_url", image_url: { url } }))
                ]
              };
            }
            return { role: item.role, content: item.content };
          });

          const { response, data } = await fetchJson(
            "https://openrouter.ai/api/v1/chat/completions",
            {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${openRouterKey}`,
                "Content-Type": "application/json",
                "HTTP-Referer": "https://idrox-ai-ashen.vercel.app",
                "X-Title": "IDROX AI Neon Brain"
              },
              body: JSON.stringify({
                model: orModel,
                messages: [{ role: "system", content: enrichedSystemText }, ...formattedHistory],
                temperature,
                max_tokens: 4096
              })
            },
            9500
          );

          if (response.ok) {
            const reply = String(data?.choices?.[0]?.message?.content || "").trim();
            if (reply) {
              return res.status(200).json({
                reply,
                answer: reply,
                text: reply,
                intent,
                sources: tavilySources.map(({ title, url }) => ({ title, url })),
                searchUsed: tavilySources.length > 0,
                model: orModel,
                provider: "openrouter-neon",
                fallback: true
              });
            }
            diagnostics.push(`OpenRouter ${orModel}: bo'sh javob`);
          } else {
            diagnostics.push(`OpenRouter ${orModel} (${response.status}): ${data?.error?.message || "xato"}`);
          }
        } catch (error) {
          diagnostics.push(`OpenRouter ${orModel}: ${error?.name === "AbortError" ? "vaqt tugadi" : (error?.message || "ulanish xatosi")}`);
        }
      }
    } else {
      diagnostics.push("OPENROUTER_API_KEY sozlanmagan");
    }

    // Tavily zaxira (fallback) qidiruv javobi: Gemini va OpenRouter ishlamasa
    if (tavilyKey && !parsedImages.length) {
      if (!tavilySources.length) {
        tavilySources = await searchTavily(effectiveCurrentText, tavilyKey, 7500);
      }
      if (tavilySources.length) {
        const tavilyReply = formatTavilyFallbackReply(effectiveCurrentText, tavilySources);
        return res.status(200).json({
          reply: tavilyReply,
          answer: tavilyReply,
          text: tavilyReply,
          intent,
          sources: tavilySources.map(({ title, url }) => ({ title, url })),
          searchUsed: true,
          model: "tavily-search",
          provider: "tavily-fallback",
          fallback: true
        });
      }
      diagnostics.push("Tavily qidiruv natija qaytarmadi");
    } else if (!tavilyKey) {
      diagnostics.push("TAVILY_API_KEY sozlanmagan");
    }

    const diagSummary = diagnostics.join(" | ");
    return res.status(200).json({
      reply: `Tashqi AI modellarga va Tavily zaxirasiga ulanib bo'lmadi (${diagSummary}). Vercel Environment Variables ichida GEMINI_API_KEY, OPENROUTER_API_KEY yoki TAVILY_API_KEY sozlamalarini tekshiring.`,
      provider: "neon-diagnostic",
      diagnostics
    });
  } catch (error) {
    console.error("IDROX AI backend xatosi:", error);
    return res.status(500).json({
      error: "Server ichida kutilmagan xatolik yuz berdi.",
      detail: error?.message || String(error)
    });
  }
}
