
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

function sendJson(res, data, status = 200) {
  Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v));
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.status(status).json(data);
}

function clean(value, max = 180) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

const blockedTerms = [
  "religion", "religious", "islam", "islamic", "muslim",
  "quran", "bible", "christian", "judaism", "hinduism",
  "buddhism", "tafsir", "fiqh", "diniy", "dini", "islom",
  "islomiy", "quron", "hadis", "bibliya", "xristian",
  "yahudiy", "buddizm", "dinshunoslik",
  "politics", "political", "government", "election",
  "parliament", "president", "communism", "socialism",
  "fascism", "democracy", "siyosat", "siyosiy",
  "saylov", "parlament", "prezident", "hukumat",
  "terrorizm", "ekstremizm", "terrorism", "extremism"
];

function isBlocked(parts) {
  const text = parts.filter(Boolean).join(" ").toLowerCase();
  return blockedTerms.some(word => text.includes(word));
}

function hash(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

async function getJson(url) {
  const response = await fetch(url, {
    headers: { "User-Agent": "IDROX-AI-Library/1.0" },
    signal: AbortSignal.timeout(12000)
  });

  if (!response.ok) {
    throw new Error("Kitob manbasi javob bermadi: " + response.status);
  }

  return response.json();
}

function fromOpenLibrary(book) {
  const title = clean(book.title, 240);
  const author = clean((book.author_name || []).join(", "));
  const subjects = (book.subject || []).slice(0, 15).map(x => clean(x, 100));
  const access = clean(book.ebook_access, 40);
  const key = clean(book.key, 120);

  return {
    id: "ol_" + hash(key || title + author),
    source: "Open Library",
    title,
    author,
    year: book.first_publish_year || null,
    subjects,
    language: (book.language || []).slice(0, 5),
    link: key ? "https://openlibrary.org" + key : "",
    openUrl: key ? "https://openlibrary.org" + key : "",
    coverUrl: book.cover_i
      ? `https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg`
      : "",
    canReadOnline: Boolean(
      book.has_fulltext || access === "public" || access === "borrowable"
    ),
    downloadAllowed: access === "public",
    accessNote: access === "public"
      ? "Manbada ochiq kirish belgisi bor."
      : "O‘qish va yuklab olish huquqini manbaning o‘zida tekshiring."
  };
}

function fromGoogleBooks(item) {
  const info = item.volumeInfo || {};
  const access = item.accessInfo || {};
  const links = [];

  if (access.pdf?.isAvailable && access.pdf.downloadLink) {
    links.push({ format: "PDF", url: access.pdf.downloadLink });
  }

  if (access.epub?.isAvailable && access.epub.downloadLink) {
    links.push({ format: "EPUB", url: access.epub.downloadLink });
  }

  const view = clean(access.viewability, 40);
  const title = clean(info.title, 240);
  const openUrl = clean(info.previewLink, 500) ||
    `https://books.google.com/books?id=${encodeURIComponent(item.id)}`;

  return {
    id: "gb_" + clean(item.id, 100),
    source: "Google Books",
    title,
    author: clean((info.authors || []).join(", ")),
    year: clean(info.publishedDate, 20),
    subjects: (info.categories || []).slice(0, 15).map(x => clean(x, 100)),
    description: clean(info.description, 700),
    language: [clean(info.language, 10)].filter(Boolean),
    link: openUrl,
    openUrl,
    coverUrl: clean(info.imageLinks?.thumbnail, 500).replace(/^http:/, "https:"),
    canReadOnline: view === "ALL_PAGES" || view === "PARTIAL",
    downloadAllowed: links.length > 0,
    downloadLinks: links,
    accessNote: links.length
      ? "Google Books yuklab olish havolasini berdi."
      : "Yuklab olish imkoniyati manba cheklovlariga bog‘liq."
  };
}

async function searchBooks(queryValue) {
  const query = clean(queryValue, 160);

  if (query.length < 2) {
    return { books: [], message: "Kamida 2 ta belgi kiriting." };
  }

  if (isBlocked([query])) {
    return {
      books: [],
      blocked: true,
      message: "Bu mavzu kutubxona qoidalariga ko‘ra qidiruvdan chiqarilgan."
    };
  }

  const encoded = encodeURIComponent(query);

  const results = await Promise.allSettled([
    getJson(
      `https://openlibrary.org/search.json?q=${encoded}&limit=20&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext`
    ),
    getJson(
      `https://www.googleapis.com/books/v1/volumes?q=${encoded}&maxResults=20&printType=books`
    )
  ]);

  const books = [];

  if (results[0].status === "fulfilled") {
    for (const item of results[0].value.docs || []) {
      const book = fromOpenLibrary(item);
      if (book.title && !isBlocked([book.title, book.author, ...book.subjects])) {
        books.push(book);
      }
    }
  }

  if (results[1].status === "fulfilled") {
    for (const item of results[1].value.items || []) {
      const book = fromGoogleBooks(item);
      if (book.title && !isBlocked([
        book.title, book.author, ...(book.subjects || []), book.description
      ])) {
        books.push(book);
      }
    }
  }

  if (!books.length && results.every(x => x.status === "rejected")) {
    const error = new Error("Kitob manbalari hozir javob bermayapti.");
    error.status = 502;
    throw error;
  }

  const unique = [];
  const seen = new Set();

  for (const book of books) {
    const key = (book.title + "|" + book.author).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(book);
    }
  }

  return {
    books: unique.slice(0, 30),
    sources: [
      { name: "Open Library", url: "https://openlibrary.org/" },
      { name: "Google Books", url: "https://books.google.com/" }
    ]
  };
}

async function redis(command, ...args) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    const error = new Error("Kitoblarni saqlash bazasi ulanmagan.");
    error.status = 503;
    throw error;
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify([command, ...args])
  });

  const data = await response.json();

  if (!response.ok || data.error) {
    throw new Error(data.error || "Saqlash bazasi xatosi.");
  }

  return data.result;
}

const userKey = userId => "idrox:library:" + hash(userId);

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;

  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); }
    catch { return {}; }
  }

  return {};
}

export default async function handler(req, res) {
  Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v));

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (!["GET", "POST"].includes(req.method)) {
    return sendJson(res, { error: "Faqat GET yoki POST mumkin." }, 405);
  }

  try {
    const body = req.method === "GET"
      ? (req.query || {})
      : await readBody(req);

    const action = clean(body.action || "search", 30).toLowerCase();

    if (action === "search") {
      const result = await searchBooks(body.q || body.query || "");
      return sendJson(res, { success: true, ...result });
    }

    if (req.method !== "POST") {
      return sendJson(res, { error: "Bu amal uchun POST kerak." }, 405);
    }

    if (action === "save") {
      const userId = clean(body.userId, 120);
      const book = body.book;
      const days = Math.max(1, Math.min(30, Number(body.days) || 7));

      if (!userId || !book || !clean(book.id, 180) || !clean(book.title, 240)) {
        return sendJson(res, { error: "userId va kitob ma’lumoti kerak." }, 400);
      }

      if (isBlocked([book.title, book.author, ...(book.subjects || [])])) {
        return sendJson(res, { error: "Bu kitob kutubxona qoidalariga mos emas." }, 403);
      }

      const now = Date.now();
      const entry = {
        ...book,
        savedAt: now,
        expiresAt: now + days * 86400000,
        days
      };

      await redis(
        "SET",
        `${userKey(userId)}:${clean(book.id, 180)}`,
        JSON.stringify(entry),
        "EX",
        days * 86400
      );

      return sendJson(res, { saved: true, book: entry });
    }

    if (action === "list") {
      const userId = clean(body.userId, 120);
      if (!userId) return sendJson(res, { error: "userId kerak." }, 400);

      const keys = await redis("KEYS", `${userKey(userId)}:*`);

      if (!Array.isArray(keys) || !keys.length) {
        return sendJson(res, { books: [] });
      }

      const values = await Promise.all(keys.map(key => redis("GET", key)));
      const books = values
        .filter(Boolean)
        .map(value => {
          try { return JSON.parse(value); }
          catch { return null; }
        })
        .filter(Boolean);

      return sendJson(res, { books });
    }

    if (action === "delete") {
      const userId = clean(body.userId, 120);
      const bookId = clean(body.bookId, 180);

      if (!userId || !bookId) {
        return sendJson(res, { error: "userId va bookId kerak." }, 400);
      }

      await redis("DEL", `${userKey(userId)}:${bookId}`);
      return sendJson(res, { deleted: true });
    }

    return sendJson(res, { error: "Noma’lum amal." }, 400);

  } catch (error) {
    console.error("IDROX library API:", error);

    return sendJson(res, {
      error: error.message || "Kutubxona serverida xatolik.",
      code: error.status === 503 ? "STORAGE_NOT_CONFIGURED" : "LIBRARY_ERROR"
    }, error.status || 500);
  }
}
  
