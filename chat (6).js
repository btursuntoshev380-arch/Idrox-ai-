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

  const fetchJson = async (url, options, timeoutMs = 12000) => {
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

  // Oddiy salomlashuv va qisqa ijtimoiy iboralarni aniqlash
  const getGreetingReply = (text = "", lang = "uz") => {
    const clean = String(text || "")
      .toLowerCase()
      .replace(/[!?.।,;:()'"«»-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!clean || clean.length > 40) return null;

    const greetingRegex =
      /^(salom|assalomu alaykum|assalom|va alaykum assalom|qalesan|qalaysan|qandaysan|nima gap|nima gaplar|yaxshimisiz|yaxshimisan|xayrli tong|xayrli kun|xayrli kech|privet|zdravstvuyte|hello|hi|hey)(\s+(do'stim|do‘stim|aka|uka|opa|singil|idrox|ai|neon|miya))?$/i;

    if (!greetingRegex.test(clean)) return null;

    if (lang === "ru") {
      return "Здравствуйте! Я IDROX AI (Neon Miya). Чем могу помочь?";
    }
    if (lang === "en") {
      return "Hello! I am IDROX AI (Neon Miya). How can I help you today?";
    }
    return "Assalomu alaykum! Men IDROX AI (Neon Miya) yordamchisiman. Sizga qanday yordam bera olaman?";
  };

  // So'kinishlarni qidiruv va modellarga yubormasdan aniqlash
  const isAbusive = (text = "") => {
    const t = String(text || "").toLowerCase().replace(/[‘’ʻʼ`´]/g, "'");
    return [
      /\bonang(ni|ga|ning)?\s+(om|am)(i|ini|iga)?\b/,
      /\b(sikaman|sikay|sikdim|sikib|siktir)\w*/,
      /\b(qo'taq|qotaq|dalbayob|dalbayop|jalab)\w*/
    ].some((rx) => rx.test(t));
  };

  const abuseReplies = {
    uz: "Bunday so'zlarga javob bera olmayman. Boshqa savolingiz bo'lsa, bajonidil yordam beraman.",
    ru: "Я не могу отвечать на такие выражения. Если есть другой вопрос, с радостью помогу.",
    en: "I can't respond to that kind of language. If you have another question, I'm glad to help."
  };

  // Kichik/sifatsiz modellarning buzilgan o'zbekcha javoblarini aniqlash filtri
  const isCorruptedUzbek = (text = "", lang = "uz") => {
    if (lang !== "uz") return false;
    const t = String(text || "").trim();
    if (!t) return true;
    const badPatterns = [
      /\b(yozishchi|ulomata|tamlikni|engizgi|uzlashadi|unutmoqdal|yoschilik|isloq|qiluvlari|ketmin|yozib ko‘riyib|ko'riyib)\b/i,
      /[\u4e00-\u9fff]/
    ];
    return badPatterns.some((rx) => rx.test(t));
  };

  // Gemini API'dan haqiqiy ishlaydigan modellarni dinamik olish
  const discoverGeminiModels = async (apiKey, envModel) => {
    const preferred = [
      envModel,
      "gemini-3.5-flash-lite",
      "gemini-3-flash-preview",
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-2.0-flash"
    ].filter(Boolean);

    try {
      const { response, data } = await fetchJson(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
        { method: "GET" },
        5000
      );
      if (response.ok && Array.isArray(data?.models)) {
        const available = data.models
          .filter(
            (m) =>
              Array.isArray(m.supportedGenerationMethods) &&
              m.supportedGenerationMethods.includes("generateContent") &&
              /gemini/i.test(m.name || "") &&
              !/embedding|imagen|veo|tts|audio|robotics|computer-use/i.test(m.name || "")
          )
          .map((m) => String(m.name).replace(/^models\//, ""));

        if (available.length) {
          const ordered = [];
          for (const p of preferred) {
            if (available.includes(p) && !ordered.includes(p)) ordered.push(p);
          }
          for (const a of available) {
            if (/flash/i.test(a) && !ordered.includes(a)) ordered.push(a);
          }
          if (ordered.length) return ordered.slice(0, 4);
        }
      }
    } catch {
      // Ro'yxat olinmasa zaxira ro'yxatga o'tadi
    }

    return preferred.filter((v, idx, arr) => arr.indexOf(v) === idx).slice(0, 4);
  };

  // OpenRouter API'dan hozir haqiqatan bepul (:free yoki 0 narxli) ishlaydigan modellarni olish
  const discoverOpenRouterModels = async (apiKey, envModel) => {
    const preferredOrder = [
      envModel && envModel.endsWith(":free") ? envModel : null,
      "openai/gpt-oss-120b:free",
      "openai/gpt-oss-20b:free",
      "google/gemma-3-27b-it:free",
      "meta-llama/llama-3.3-70b-instruct:free",
      "qwen/qwen3-235b-a22b:free",
      "deepseek/deepseek-r1-0528:free"
    ].filter((m) => m && m !== "openrouter/free" && m !== "openrouter/auto");

    try {
      const { response, data } = await fetchJson(
        "https://openrouter.ai/api/v1/models",
        {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` }
        },
        5000
      );
      if (response.ok && Array.isArray(data?.data)) {
        const freeModels = data.data
          .filter((m) => {
            const id = String(m?.id || "");
            const promptPrice = Number(m?.pricing?.prompt ?? 1);
            const completionPrice = Number(m?.pricing?.completion ?? 1);
            return id.endsWith(":free") || (promptPrice === 0 && completionPrice === 0);
          })
          .map((m) => String(m.id));

        if (freeModels.length) {
          const ordered = [];
          for (const p of preferredOrder) {
            if (freeModels.includes(p) && !ordered.includes(p)) ordered.push(p);
          }
          for (const id of freeModels) {
            if (
              /(gpt-oss|gemma-3-27b|llama-3\.3-70b|qwen3|deepseek|mistral-small)/i.test(id) &&
              !ordered.includes(id)
            ) {
              ordered.push(id);
            }
          }
          if (ordered.length) return ordered.slice(0, 4);
        }
      }
    } catch {
      // Ro'yxat olinmasa zaxira ro'yxatga o'tadi
    }

    return [
      "openai/gpt-oss-120b:free",
      "google/gemma-3-27b-it:free",
      "meta-llama/llama-3.3-70b-instruct:free"
    ];
  };

  const searchTavily = async (query, apiKey, timeoutMs = 7000) => {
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
            include_answer: true
          })
        },
        timeoutMs
      );
      if (!response.ok || !Array.isArray(data?.results)) return [];
      const results = data.results
        .filter((r) => r && r.url)
        .map((r) => ({
          title: String(r.title || "Tavily manbasi").trim(),
          url: String(r.url).trim(),
          snippet: String(r.content || "")
            .replace(/#+\s*/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 320)
        }));
      if (data.answer && results.length) {
        results[0].directAnswer = String(data.answer).trim();
      }
      return results;
    } catch {
      return [];
    }
  };

  // Tavily ishlamasa, bepul Wikipedia (uz/ru/en) zaxira qidiruvi
  const searchWikipediaFallback = async (query, timeoutMs = 6000) => {
    const cleanQ = String(query || "")
      .replace(/[?!.,«»"']/g, " ")
      .replace(/\b(qachon|yozgan|ekan|kim|nima|qayerda|haqida|malumot|ma'lumot|ber|ayt)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleanQ) return [];

    for (const lang of ["uz", "ru", "en"]) {
      try {
        const url =
          `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=` +
          encodeURIComponent(cleanQ) +
          "&format=json&utf8=1&srlimit=3";
        const { response, data } = await fetchJson(url, { method: "GET" }, timeoutMs);
        const results = data?.query?.search;
        if (response.ok && Array.isArray(results) && results.length) {
          return results.map((item) => ({
            title: String(item.title || "Wikipedia").trim(),
            url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(item.title || "").replace(/\s+/g, "_"))}`,
            snippet: String(item.snippet || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()
          }));
        }
      } catch {
        // Keyingi tilga o'tadi
      }
    }
    return [];
  };

  const formatSearchFallbackReply = (queryText, sources, language) => {
    const lines = [];
    // Tavily xulosasi odatda inglizcha bo'ladi
    if (language === "en" && sources[0]?.directAnswer) {
      lines.push(sources[0].directAnswer);
      lines.push("");
    }
    lines.push(`"${queryText.slice(0, 120)}" bo‘yicha topilgan manbalar:`);
    lines.push("");
    sources.slice(0, 3).forEach((s, idx) => {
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

    if (isAbusive(message)) {
      const reply = abuseReplies[language] || abuseReplies.uz;
      return res.status(200).json({
        reply,
        answer: reply,
        text: reply,
        intent: "abuse",
        sources: [],
        searchUsed: false,
        model: "neon-abuse-filter",
        provider: "local-filter"
      });
    }

    const parsedImages = images.map(parseDataUrl).filter(Boolean);
    const greetingReply = !parsedImages.length && !filesInfo.length
      ? getGreetingReply(effectiveCurrentText, language)
      : null;

    const intent = detectIntent(
      effectiveCurrentText,
      mode,
      images.length > 0,
      filesInfo.length > 0
    );
    const intentInstruction = getIntentInstruction(intent);
    const temperature =
      typeof body.temperature === "number"
        ? Math.max(0.1, Math.min(1.0, body.temperature))
        : (intent === "music" || intent === "poetry" ? 0.8 : intent === "fix_errors" ? 0.2 : 0.35);

    const systemText = `Sen IDROX AI (Neon Miya) yordamchisisan.
Qoidalar:
1. Foydalanuvchining savoliga to'g'ridan-to'g'ri, aniq va mazmunli javob ber.
2. TIL SIFATI (JUDA MUHIM): Javobni faqat sof, tabiiy va adabiy o'zbek tilida (yoki foydalanuvchi so'ragan tilda) yoz. O'zbek tilida mavjud bo'lmagan uydirma so'zlar, buzilgan qo'shimchalar yoki ma'nosiz jumlalarni aslo ishlatma.
3. Savol so'zlarini (masalan, "Qachon", "Kim", "Qayerda") hech qachon odam ismi deb o'ylama.
4. Kod, dastur yoki hujjat so'ralsa — to'liq ishlaydigan, tayyor kod yoki matn yoz.
5. Xato tuzatish so'ralsa — avval xato va sababini ko'rsat, keyin to'liq to'g'rilangan variantni ber.
6. Rasm/skreenshot yuborilsa — undagi ma'lumot, kod yoki muammoni tahlil qilib aniq yechim ber.
7. Tanlangan til: ${language}. Bilmagan narsani to'qima.${intentInstruction}`;

    const tavilyKey = process.env.TAVILY_API_KEY;
    const shouldEnrichWithTavily =
      Boolean(tavilyKey) &&
      !greetingReply &&
      !parsedImages.length &&
      intent !== "poetry" &&
      intent !== "music" &&
      intent !== "fix_errors";

    let tavilySources = [];
    let tavilyContext = "";
    if (shouldEnrichWithTavily) {
      tavilySources = await searchTavily(effectiveCurrentText, tavilyKey, 6500);
      if (tavilySources.length) {
        tavilyContext =
          "\n\nTAVILY QIDIRUV NATIJALARI (faqat savolga aniq mos kelsa foydalan, aks holda o'zing bilgan aniq ma'lumotni ber):\n" +
          tavilySources
            .map((s, i) => `${i + 1}. ${s.title} (${s.url}) — ${s.snippet}`)
            .join("\n");
      }
    }

    const enrichedSystemText = systemText + tavilyContext;
    const diagnostics = [];

    // 1-BOSQICH: Google Gemini API
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      const geminiModels = await discoverGeminiModels(geminiKey, process.env.GEMINI_MODEL);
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

          const basePayload = {
            systemInstruction: { parts: [{ text: enrichedSystemText }] },
            contents: geminiContents,
            generationConfig: {
              temperature,
              topP: 0.9,
              maxOutputTokens: 4096
            }
          };

          let { response, data } = await fetchJson(
            geminiUrl,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(
                parsedImages.length || greetingReply
                  ? basePayload
                  : { ...basePayload, tools: [{ google_search: {} }] }
              )
            },
            10000
          );

          if (!response.ok && !parsedImages.length && !greetingReply && response.status === 400) {
            ({ response, data } = await fetchJson(
              geminiUrl,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(basePayload)
              },
              10000
            ));
          }

          if (response.ok) {
            const candidate = data?.candidates?.[0];
            const reply = (candidate?.content?.parts || [])
              .map((part) => (typeof part.text === "string" ? part.text : ""))
              .join("")
              .trim();

            if (reply && !isCorruptedUzbek(reply, language)) {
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
            diagnostics.push(`${gModel}: bo'sh yoki sifatsiz javob`);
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

    // 2-BOSQICH: OpenRouter API
    const openRouterKey = process.env.OPENROUTER_API_KEY;
    if (openRouterKey) {
      const openRouterModels = await discoverOpenRouterModels(openRouterKey, process.env.OPENROUTER_MODEL);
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
                Authorization: `Bearer ${openRouterKey}`,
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
            11000
          );

          if (response.ok) {
            const reply = String(data?.choices?.[0]?.message?.content || "").trim();
            if (reply && !isCorruptedUzbek(reply, language)) {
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
            diagnostics.push(`OpenRouter ${orModel}: bo'sh yoki buzilgan o'zbekcha javob o'tkazib yuborildi`);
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

    // Oddiy salomlashuv bo'lsa, qidiruvga yubormasdan toza javob qaytaramiz
    if (greetingReply) {
      return res.status(200).json({
        reply: greetingReply,
        answer: greetingReply,
        text: greetingReply,
        intent: "greeting",
        sources: [],
        searchUsed: false,
        model: "neon-greeting-handler",
        provider: "local-greeting"
      });
    }

    console.warn("AI modellar javob bermadi:", diagnostics);

    // 3-BOSQICH: Tavily yoki Wikipedia ochiq qidiruv zaxirasi
    if (!parsedImages.length) {
      if (tavilyKey && !tavilySources.length) {
        tavilySources = await searchTavily(effectiveCurrentText, tavilyKey, 7000);
      }
      if (!tavilySources.length) {
        tavilySources = await searchWikipediaFallback(effectiveCurrentText, 6000);
      }
      if (tavilySources.length) {
        const fallbackReply = formatSearchFallbackReply(effectiveCurrentText, tavilySources, language);
        return res.status(200).json({
          reply: fallbackReply,
          answer: fallbackReply,
          text: fallbackReply,
          intent,
          sources: tavilySources.map(({ title, url }) => ({ title, url })),
          searchUsed: true,
          model: tavilyKey ? "tavily-search" : "wikipedia-fallback",
          provider: "search-fallback",
          fallback: true
        });
      }
    }

    return res.status(200).json({
      reply:
        "Hozircha tashqi AI modellarning bepul so‘rov limiti vaqtincha to‘lgani sababli to‘liq javob qaytarib bo‘lmadi. Iltimos, birozdan so‘ng qayta urinib ko‘ring yoki aniq faktik savol yozing.",
      provider: "neon-quota-notice",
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
