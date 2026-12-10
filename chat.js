// IDROX AI — Vercel Serverless API
// Faylni: api/chat.js nomi bilan joylashtiring.
// Node.js 18+ (global fetch mavjud bo'lishi kerak).

const DEFAULT_ORIGIN = process.env.ALLOWED_ORIGIN || "*";
const MAX_HISTORY = 16;
const MAX_MESSAGE_CHARS = 12000;

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", DEFAULT_ORIGIN);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Faqat POST so'rovi qabul qilinadi." });
  }

  try {
    const body = parseBody(req.body);
    const rawMessages = Array.isArray(body.messages)
      ? body.messages
      : Array.isArray(body.history)
        ? body.history
        : [];

    const messages = normalizeMessages(rawMessages);
    const single = String(body.message || body.prompt || body.text || body.query || "").trim();
    // Frontend may send the current prompt separately from prior conversation history.
    if (single && (!messages.length || messages[messages.length - 1].role !== "user" || messages[messages.length - 1].content !== single)) {
      messages.push({ role: "user", content: single.slice(0, MAX_MESSAGE_CHARS) });
    }
    if (!messages.length) {
      return res.status(400).json({ ok: false, error: "Xabar bo'sh. Matn yuboring." });
    }

    const lastMessage = messages[messages.length - 1].content;
    const requestedAction = String(body.action || "auto").toLowerCase();
    const action = detectAction(requestedAction, lastMessage);

    if (action === "image") {
      const result = await createImage(lastMessage, body);
      return res.status(200).json({ ok: true, type: "image", ...result });
    }

    if (action === "video") {
      const result = await createVideo(lastMessage, body);
      return res.status(200).json({ ok: true, type: "video", ...result });
    }

    const answer = await answerChat(messages, body);
    return res.status(200).json({
      ok: true,
      type: "chat",
      reply: answer,
      text: answer,
      answer,
      content: answer,
      message: answer,
      choices: [{ message: { role: "assistant", content: answer } }]
    });
  } catch (error) {
    console.error("IDROX API error:", error);
    const status = error.statusCode || 500;
    return res.status(status).json({
      ok: false,
      error: error.publicMessage || "Serverda xatolik yuz berdi. Keyinroq qayta urinib ko'ring."
    });
  }
};

function parseBody(input) {
  if (!input) return {};
  if (typeof input === "string") {
    try { return JSON.parse(input); } catch { return { message: input }; }
  }
  return typeof input === "object" ? input : {};
}

function extractText(item) {
  if (typeof item === "string") return item;
  if (!item || typeof item !== "object") return "";
  if (typeof item.content === "string") return item.content;
  if (typeof item.text === "string") return item.text;
  if (typeof item.message === "string") return item.message;
  if (Array.isArray(item.content)) {
    return item.content.map(part => typeof part === "string" ? part : (part?.text || part?.content || "")).join(" ");
  }
  if (Array.isArray(item.parts)) {
    return item.parts.map(part => typeof part === "string" ? part : (part?.text || "")).join(" ");
  }
  return "";
}

function normalizeMessages(list) {
  const result = [];
  for (const item of list.slice(-MAX_HISTORY)) {
    if (!item || typeof item !== "object" || item.role === "system") continue;
    const content = extractText(item).trim().slice(0, MAX_MESSAGE_CHARS);
    if (!content) continue;
    const role = ["assistant", "model"].includes(item.role) ? "assistant" : "user";
    const previous = result[result.length - 1];
    if (previous && previous.role === role) previous.content += "\n" + content;
    else result.push({ role, content });
  }
  while (result.length && result[0].role !== "user") result.shift();
  return result;
}

function detectAction(requested, prompt) {
  if (["image", "img", "rasm"].includes(requested)) return "image";
  if (["video", "vid"].includes(requested)) return "video";
  if (["chat", "text", "search", "code", "task"].includes(requested)) requested = "auto";
  if (requested !== "auto") return "chat";

  // Foydalanuvchi aniq rasm yoki video yaratishni so'raganda avtomatik aniqlash.
  if (/(video|ролик|видео).{0,35}(yarat|yas|chiz|tayyorla|generat)|\b(video yarat|video yas|video tayyorla)\b/i.test(prompt)) return "video";
  if (/(rasm|surat|image|picture|photo).{0,45}(yarat|chiz|generat|tayyorla)|\b(rasm yarat|rasm chiz|surat yarat|chizib ber)\b/i.test(prompt)) return "image";
  return "chat";
}

function getTodayUz() {
  return new Date().toLocaleDateString("uz-UZ", {
    timeZone: "Asia/Tashkent", year: "numeric", month: "long", day: "numeric", weekday: "long"
  });
}

function buildSystemPrompt(extraSearch = "", body = {}) {
  const languageNames = { uz: "o'zbek", ru: "rus", en: "ingliz", tr: "turk", ar: "arab", kk: "qozoq", tg: "tojik" };
  const selectedLanguage = languageNames[String(body.language || "").toLowerCase()];
  const taskMode = String(body.mode || "").toLowerCase() === "task";
  return [
    "Sen IDROX AI san: aqlli, foydali, ko'p tilli yordamchi.",
    selectedLanguage ? "Interfeys tanlangan til: " + selectedLanguage + ". Foydalanuvchi boshqa tilda yozmasa, shu tilda javob ber." : "Foydalanuvchi qaysi tilda yozsa, o'sha tilda ravon va tabiiy javob ber.",
    "O'zbek tilida imlo qoidalariga rioya qil; ma'nosiz so'z va uydirma fakt ishlatma.",
    "Dasturlash so'ralganda to'liq, ishlaydigan kod yoz; kerakli fayl nomi va o'rnatish qadamlarini ko'rsat.",
    "Bilmagan narsangni aniq bilmasligingni ayt. Internetdan tekshirilmagan ma'lumotni hozirgi fakt sifatida ko'rsatma.",
    taskMode ? "Vazifa rejimi: topshiriqni tartibli, bosqichma-bosqich va to'liq bajar; talaba topshiriqlarida mavzu, reja, kirish, asosiy qism, xulosa va adabiyotlar tuzilmasini qo'lla." : "Chat rejimi: suhbatdosh, aniq va foydali bo'l.",
    "Bugungi sana (Toshkent): " + getTodayUz() + ".",
    extraSearch
  ].filter(Boolean).join("\n");
}

function cleanText(value) {
  return String(value || "")
    .replace(/^\s*constraints\s*:[\s\S]*?(?=\n\s*\n|$)/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function answerChat(messages, body) {
  const geminiKey = String(process.env.GEMINI_API_KEY || "").trim();
  const openRouterKey = String(process.env.OPENROUTER_API_KEY || "").trim();
  const tavilyKey = String(process.env.TAVILY_API_KEY || "").trim();
  if (!geminiKey && !openRouterKey) {
    const error = new Error("API kalitlari sozlanmagan.");
    error.statusCode = 503;
    error.publicMessage = "Gemini yoki OpenRouter API kalitini Vercel Environment Variables bo'limiga kiriting.";
    throw error;
  }

  let searchContext = "";
  const last = messages[messages.length - 1].content;
  const wantsSearch = body.webSearch === true || /(internetdan qidir|internetda qidir|web search|yangilik|bugun|hozirgi kurs|dollar kursi|ob-havo|ob havo|eng yangi|so'nggi xabar)/i.test(last);
  if (wantsSearch && tavilyKey) searchContext = await searchWeb(last, tavilyKey);

  const systemPrompt = buildSystemPrompt(searchContext, body);
  const errors = [];

  if (geminiKey) {
    try {
      const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const contents = messages.map(message => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }]
      }));
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const response = await fetchWithTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: Number(process.env.MAX_OUTPUT_TOKENS || 4096)
          }
        })
      }, 30000);
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const answer = (data.candidates?.[0]?.content?.parts || [])
          .filter(part => !part.thought && typeof part.text === "string")
          .map(part => part.text).join("");
        if (cleanText(answer)) return cleanText(answer);
      }
      errors.push("Gemini: " + (data.error?.message || response.status));
    } catch (error) {
      errors.push("Gemini: " + (error.name === "AbortError" ? "vaqt tugadi" : error.message));
    }
  }

  if (openRouterKey) {
    try {
      const model = process.env.OPENROUTER_MODEL || "openrouter/auto";
      const response = await fetchWithTimeout("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + openRouterKey,
          "HTTP-Referer": process.env.APP_URL || "https://idrox-ai.vercel.app",
          "X-Title": "IDROX AI"
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: systemPrompt }, ...messages],
          temperature: 0.35,
          max_tokens: Number(process.env.MAX_OUTPUT_TOKENS || 4096)
        })
      }, 30000);
      const data = await response.json().catch(() => ({}));
      const answer = cleanText(data.choices?.[0]?.message?.content);
      if (response.ok && answer) return answer;
      errors.push("OpenRouter: " + (data.error?.message || response.status));
    } catch (error) {
      errors.push("OpenRouter: " + (error.name === "AbortError" ? "vaqt tugadi" : error.message));
    }
  }

  const error = new Error("AI provayderlaridan javob olinmadi.");
  error.statusCode = 503;
  error.publicMessage = "Hozir AI javob bera olmadi. API kalitlari, model nomi va limitlarni tekshiring. " + errors.join(" | ");
  throw error;
}

async function searchWeb(query, apiKey) {
  try {
    const response = await fetchWithTimeout("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query: query.slice(0, 400),
        search_depth: "basic",
        max_results: 5,
        include_answer: true
      })
    }, 10000);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return "Internet qidiruvi vaqtincha ishlamadi.";
    const lines = [];
    if (data.answer) lines.push("Qidiruv xulosasi: " + data.answer);
    for (const item of (data.results || []).slice(0, 5)) {
      if (item.title || item.content) {
        lines.push(`- ${item.title || "Manba"}: ${String(item.content || "").slice(0, 700)}${item.url ? " URL: " + item.url : ""}`);
      }
    }
    return lines.length ? "Internet qidiruvidan olingan ma'lumotlar (faktlarni manbalar bilan tekshir):\n" + lines.join("\n") : "";
  } catch {
    return "Internet qidiruvi vaqtincha ishlamadi.";
  }
}

async function createImage(prompt, body) {
  const cleanPrompt = String(body.imagePrompt || prompt).trim().slice(0, 1500);
  if (!cleanPrompt) throw publicError(400, "Rasm uchun tavsif yozing.");

  // Pollinations public image endpoint. Xizmat limiti va mavjudligi provayderga bog'liq.
  const model = process.env.POLLINATIONS_MODEL || "flux";
  const params = new URLSearchParams({ model, nologo: "true", safe: "true" });
  const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?${params.toString()}`;
  return {
    reply: "Rasm tayyorlash so'rovi yuborildi.",
    text: "Rasm tayyorlash so'rovi yuborildi.",
    imageUrl,
    prompt: cleanPrompt,
    provider: "Pollinations"
  };
}

async function createVideo(prompt, body) {
  const endpoint = String(process.env.VIDEO_API_URL || "").trim();
  const apiKey = String(process.env.VIDEO_API_KEY || "").trim();
  if (!endpoint || !apiKey) {
    throw publicError(503, "Video yaratish provayderi ulanmagan. VIDEO_API_URL va VIDEO_API_KEY sozlang. Video API provayderingizni tanlash kerak.");
  }

  // Adapter: tanlangan video provayderi JSON {prompt: "..."} qabul qilishi kerak.
  // Uning javobi odatda {id, status, video_url, url, ...} ko'rinishida bo'lishi mumkin.
  const response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey
    },
    body: JSON.stringify({
      prompt: String(body.videoPrompt || prompt).trim().slice(0, 2000),
      duration: Number(body.duration || 5),
      aspect_ratio: body.aspectRatio || "16:9"
    })
  }, 45000);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw publicError(502, "Video xizmati xato qaytardi: " + (data.error?.message || data.message || response.status));
  }
  const videoUrl = data.video_url || data.url || data.output?.url || data.output?.[0] || null;
  return {
    reply: data.status === "queued" || data.status === "processing"
      ? "Video yaratish boshlandi. Natija tayyor bo'lishi uchun provayder holatini tekshirish kerak."
      : "Video yaratish so'rovi qabul qilindi.",
    text: "Video yaratish so'rovi qabul qilindi.",
    videoUrl,
    jobId: data.id || data.request_id || null,
    status: data.status || "submitted",
    providerResponse: data
  };
}

function publicError(statusCode, publicMessage) {
  const error = new Error(publicMessage);
  error.statusCode = statusCode;
  error.publicMessage = publicMessage;
  return error;
}
