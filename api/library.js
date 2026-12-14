// IDROX AI — Kutubxona API (Vercel Node.js Serverless Function)
// GET  /api/library?action=search&q=anatomiya
// POST /api/library { action: "save", userId: "...", days: 7, book: {...} }
// POST /api/library { action: "list", userId: "..." }
// POST /api/library { action: "delete", userId: "...", bookId: "..." }

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

function send(res, status, data) {
  return res
    .status(status)
    .setHeader("Content-Type", "application/json; charset=utf-8")
    .setHeader("Cache-Control", "no-store")
    .json(data);
}

const clean = (v, n = 200) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";

const blockedTerms = [
  "religion", "religious", "islam", "islamic", "muslim", "quran", "koran", "hadith",
  "bible", "christian", "christianity", "judaism", "jewish", "hindu", "hinduism",
  "buddhism", "buddhist", "tafsir", "fiqh", "theology", "prayer", "worship",
  "diniy", "dini", "islom", "islomiy", "qur'on", "quron", "hadis", "bibliya",
  "xristian", "yahudiy", "buddizm", "hinduizm", "dinshunoslik",
  "politics", "political", "politician", "government", "election", "parliament",
  "president", "party politics", "ideology", "communism", "socialism",
  "nationalism", "fascism", "democracy", "geopolitics", "siyosat", "siyosiy",
  "saylov", "parlament", "prezident", "hukumat", "mafkur", "kommunizm",
  "sotsializm", "fashizm", "terrorism", "terrorist propaganda",
  "violent extremism", "extremist propaganda", "terrorizm", "ekstremizm"
];

function blocked(parts) {
  const s = parts.filter(Boolean).join(" ").toLowerCase();
  return blockedTerms.some((term) => s.includes(term));
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Tashqi manba xatosi: HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function isDirectFileUrl(url = "") {
  return /\.(pdf|epub|txt|djvu|fb2)(\?|#|$)/i.test(url);
}

function sanitizeTextBlock(raw, maxLen = 12000) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxLen);
}

async function searchTavilyBooks(query) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return { items: [], error: "TAVILY_API_KEY sozlanmagan." };
  }

  const bookQuery = `${query} kitob OR darslik OR pdf OR matn`;
  const data = await fetchWithTimeout(
    "https://api.tavily.com/search",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query: bookQuery,
        search_depth: "basic",
        max_results: 10,
        include_raw_content: "text",
      }),
    },
    14000
  );

  const results = Array.isArray(data.results) ? data.results : [];
  const items = [];

  for (const r of results) {
    const url = clean(r.url, 600);
    if (!url || !/^https?:\/\//i.test(url)) continue;

    const title = clean(r.title, 240) || `${query} — manba`;
    const snippet = clean(r.content, 500);
    const readerText = sanitizeTextBlock(r.raw_content || r.content || "", 12000);
    const directPdf = isDirectFileUrl(url);

    if (blocked([title, snippet, readerText.slice(0, 1500)])) continue;

    const downloadLinks = [];
    if (directPdf) {
      downloadLinks.push({
        format: url.toLowerCase().includes(".epub") ? "EPUB" : "PDF",
        url,
      });
    }

    items.push({
      id: "tv_" + hash(url + "|" + title),
      source: "Tavily",
      title,
      author: "",
      year: "",
      subjects: ["Tavily", query],
      description: snippet || "Tavily qidiruvi orqali topilgan manba.",
      readerText,
      directFileUrl: directPdf ? url : "",
      openUrl: url,
      coverUrl: "",
      canReadInApp: Boolean(readerText.length > 120 || directPdf),
      downloadAllowed: downloadLinks.length > 0 || readerText.length > 120,
      downloadLinks,
      accessNote: directPdf
        ? "To‘g‘ridan-to‘g‘ri fayl havolasi topildi."
        : readerText.length > 120
          ? "Matn ilova ichida o‘qish va .txt fayl sifatida yuklab olish uchun tayyorlandi."
          : "Manba sahifasini ochish mumkin.",
    });
  }

  return { items, error: "" };
}

function fromGoogleBooks(item) {
  const v = item.volumeInfo || {};
  const a = item.accessInfo || {};

  const title = clean(v.title, 240);
  const author = clean((v.authors || []).join(", "), 200);
  const subjects = (v.categories || []).slice(0, 12).map((x) => clean(x, 100));
  const description = clean(v.description, 700);

  const downloadLinks = [];
  if (a.pdf?.isAvailable && a.pdf.downloadLink) {
    downloadLinks.push({ format: "PDF", url: a.pdf.downloadLink });
  }
  if (a.epub?.isAvailable && a.epub.downloadLink) {
    downloadLinks.push({ format: "EPUB", url: a.epub.downloadLink });
  }

  const directFileUrl = downloadLinks[0]?.url || "";
  const readerText = sanitizeTextBlock(
    [
      title ? `Kitob: ${title}` : "",
      author ? `Muallif: ${author}` : "",
      v.publishedDate ? `Chop etilgan: ${v.publishedDate}` : "",
      description ? `Tavsif / Annotatsiya:\n${description}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    6000
  );

  const previewUrl =
    clean(v.previewLink, 500) ||
    `https://books.google.com/books?id=${encodeURIComponent(item.id || "")}`;

  return {
    id: "gb_" + clean(item.id, 100),
    source: "Google Books",
    title,
    author,
    year: clean(v.publishedDate, 20),
    subjects,
    description,
    readerText,
    directFileUrl,
    openUrl: previewUrl,
    coverUrl: clean(v.imageLinks?.thumbnail, 500).replace(/^http:/, "https:"),
    canReadInApp: Boolean(directFileUrl || readerText.length > 40),
    downloadAllowed: downloadLinks.length > 0 || readerText.length > 40,
    downloadLinks,
    accessNote: downloadLinks.length
      ? "Google Books ochiq yuklab olish havolasini taqdim etdi."
      : "Google Books ma’lumoti va annotatsiyasi ilova ichida ko‘rsatiladi.",
  };
}

async function searchGoogleBooks(query) {
  const enc = encodeURIComponent(query);
  const data = await fetchWithTimeout(
    `https://www.googleapis.com/books/v1/volumes?q=${enc}&maxResults=15&printType=books`,
    {
      headers: {
        "User-Agent": "IDROX-AI-Library/1.0",
        "Accept": "application/json",
      },
    },
    12000
  );

  const items = [];
  for (const item of data.items || []) {
    const book = fromGoogleBooks(item);
    if (
      book.title &&
      !blocked([book.title, book.author, ...book.subjects, book.description])
    ) {
      items.push(book);
    }
  }
  return items;
}

async function searchBooks(query) {
  const q = clean(query, 160);

  if (q.length < 2) {
    return {
      books: [],
      message: "Kamida 2 ta belgi kiriting.",
    };
  }

  if (blocked([q])) {
    return {
      books: [],
      blocked: true,
      message: "Bu mavzu kutubxona qoidalariga ko‘ra qidiruvdan chiqarilgan.",
    };
  }

  const [tavilyRes, gbRes] = await Promise.allSettled([
    searchTavilyBooks(q),
    searchGoogleBooks(q),
  ]);

  const combined = [];
  let tavilyError = "";

  if (tavilyRes.status === "fulfilled") {
    tavilyError = tavilyRes.value.error || "";
    combined.push(...(tavilyRes.value.items || []));
  } else {
    tavilyError = tavilyRes.reason?.message || "Tavily qidiruvida xatolik.";
  }

  if (gbRes.status === "fulfilled") {
    combined.push(...(gbRes.value || []));
  }

  const seen = new Set();
  const books = [];

  for (const book of combined) {
    const key = `${(book.title || "").toLowerCase()}|${(book.author || "").toLowerCase()}|${(book.openUrl || "").toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      books.push(book);
    }
  }

  return {
    books: books.slice(0, 25),
    sources: [
      { name: "Tavily", url: "https://tavily.com/" },
      { name: "Google Books", url: "https://books.google.com/" },
    ],
    tavilyConfigured: Boolean(process.env.TAVILY_API_KEY),
    warning: !process.env.TAVILY_API_KEY
      ? "Tavily kaliti (TAVILY_API_KEY) Vercel muhitida sozlanmagan; hozircha Google Books natijalari ko‘rsatilmoqda."
      : tavilyError || "",
    note: "Ochiq matn yoki fayl topilgan kitoblarni saytdan chiqmasdan o‘qish va yuklab olish mumkin; mualliflik huquqi cheklangan kitoblar faqat ruxsat etilgan doirada ko‘rsatiladi.",
  };
}

async function redis(command, ...args) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    const error = new Error(
      "Saqlash bazasi ulanmagan: Upstash Redis kalitlari kerak."
    );
    error.status = 503;
    throw error;
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([command, ...args]),
  });

  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error || "Saqlash bazasi xatosi.");
  }
  return data.result;
}

const userKey = (id) => "idrox:library:" + hash(id);

function parseBody(req) {
  if (req.method === "GET") return req.query || {};
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

export default async function handler(req, res) {
  Object.entries(CORS).forEach(([key, value]) => {
    res.setHeader(key, value);
  });

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  try {
    const body = parseBody(req);
    const action = clean(body.action || "search", 30).toLowerCase();

    if (action === "search") {
      const result = await searchBooks(body.q || body.query || "");
      return send(res, 200, result);
    }

    if (req.method !== "POST") {
      return send(res, 405, { error: "Bu amal uchun POST kerak." });
    }

    if (action === "save") {
      const uid = clean(body.userId, 120);
      const book = body.book;
      const days = Math.max(1, Math.min(30, Number(body.days) || 7));

      if (!uid || !book || !clean(book.id, 180) || !clean(book.title, 240)) {
        return send(res, 400, { error: "userId va kitob ma’lumoti kerak." });
      }

      if (blocked([book.title, book.author, ...(book.subjects || [])])) {
        return send(res, 403, { error: "Bu kitob kutubxona qoidalariga mos emas." });
      }

      const now = Date.now();
      const entry = {
        ...book,
        savedAt: now,
        expiresAt: now + days * 86400000,
        days,
      };

      await redis(
        "SET",
        `${userKey(uid)}:${clean(book.id, 180)}`,
        JSON.stringify(entry),
        "EX",
        days * 86400
      );

      return send(res, 200, { saved: true, book: entry });
    }

    if (action === "list") {
      const uid = clean(body.userId, 120);
      if (!uid) {
        return send(res, 400, { error: "userId kerak." });
      }

      const keys = await redis("KEYS", `${userKey(uid)}:*`);
      if (!Array.isArray(keys) || !keys.length) {
        return send(res, 200, { books: [] });
      }

      const values = await Promise.all(keys.map((key) => redis("GET", key)));
      const books = values
        .filter(Boolean)
        .map((value) => {
          try {
            return JSON.parse(value);
          } catch {
            return null;
          }
        })
        .filter(Boolean);

      return send(res, 200, { books });
    }

    if (action === "delete") {
      const uid = clean(body.userId, 120);
      const id = clean(body.bookId, 180);
      if (!uid || !id) {
        return send(res, 400, { error: "userId va bookId kerak." });
      }
      await redis("DEL", `${userKey(uid)}:${id}`);
      return send(res, 200, { deleted: true });
    }

    return send(res, 400, {
      error: "Noma’lum amal: search, save, list, delete.",
    });
  } catch (error) {
    console.error("IDROX LIBRARY ERROR:", error);
    return send(res, error.status || 500, {
      error: error.message || "Kutubxona serverida xatolik.",
      code: error.status === 503 ? "STORAGE_NOT_CONFIGURED" : "LIBRARY_ERROR",
    });
  }
}
