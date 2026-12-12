

// IDROX AI — Kutubxona API (Vercel Node.js Serverless Function)
// GET /api/library?action=search&q=biology
// POST {action:"save",userId:"...",days:7,book:{...}}
// POST {action:"list",userId:"..."}
// POST {action:"delete",userId:"...",bookId:"..."}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

function send(res, status, data) {
  return res.status(status)
    .setHeader("Content-Type", "application/json; charset=utf-8")
    .setHeader("Cache-Control", "no-store")
    .json(data);
}

const clean = (v, n = 180) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";

const blockedTerms = [
  "religion","religious","islam","islamic","muslim","quran","koran","hadith",
  "bible","christian","christianity","judaism","jewish","hindu","hinduism",
  "buddhism","buddhist","tafsir","fiqh","theology","prayer","worship",
  "diniy","dini","islom","islomiy","qur'on","quron","hadis","bibliya",
  "xristian","yahudiy","buddizm","hinduizm","dinshunoslik",
  "politics","political","politician","government","election","parliament",
  "president","party politics","ideology","communism","socialism",
  "nationalism","fascism","democracy","geopolitics","siyosat","siyosiy",
  "saylov","parlament","prezident","hukumat","mafkur","kommunizm",
  "sotsializm","fashizm","terrorism","terrorist propaganda",
  "violent extremism","extremist propaganda","terrorizm","ekstremizm"
];

function blocked(parts) {
  const s = parts.filter(Boolean).join(" ").toLowerCase();
  return blockedTerms.some(term => s.includes(term));
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

async function getJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "IDROX-AI-Library/1.0",
        "Accept": "application/json"
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error("Kitob manbasi javob bermadi: " + response.status);
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function fromOpenLibrary(d) {
  const title = clean(d.title, 240);
  const author = clean((d.author_name || []).join(", "));
  const subjects = (d.subject || [])
    .slice(0, 15)
    .map(x => clean(x, 100));

  const access = clean(d.ebook_access, 40);
  const key = clean(d.key, 120);

  return {
    id: "ol_" + hash(key || title + author),
    source: "Open Library",
    title,
    author,
    year: d.first_publish_year || null,
    subjects,
    language: (d.language || []).slice(0, 5),
    openUrl: key ? "https://openlibrary.org" + key : "",
    coverUrl: d.cover_i
      ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`
      : "",
    canReadOnline: Boolean(
      d.has_fulltext ||
      access === "public" ||
      access === "borrowable"
    ),
    downloadAllowed: access === "public",
    accessNote: access === "public"
      ? "Manbada ochiq kirish belgisi bor; foydalanish huquqini manbaning o‘zida tekshiring."
      : access === "borrowable"
        ? "Faqat manba ruxsat bergan qarzga olish/o‘qish tartibida."
        : "Yuklab olish huquqi manbada alohida tekshiriladi."
  };
}

function fromGoogleBooks(item) {
  const v = item.volumeInfo || {};
  const a = item.accessInfo || {};

  const title = clean(v.title, 240);
  const author = clean((v.authors || []).join(", "));
  const subjects = (v.categories || [])
    .slice(0, 15)
    .map(x => clean(x, 100));

  const downloadLinks = [];

  if (a.pdf?.isAvailable && a.pdf.downloadLink) {
    downloadLinks.push({
      format: "PDF",
      url: a.pdf.downloadLink
    });
  }

  if (a.epub?.isAvailable && a.epub.downloadLink) {
    downloadLinks.push({
      format: "EPUB",
      url: a.epub.downloadLink
    });
  }

  const view = clean(a.viewability, 40);

  return {
    id: "gb_" + clean(item.id, 100),
    source: "Google Books",
    title,
    author,
    year: clean(v.publishedDate, 20),
    subjects,
    description: clean(v.description, 700),
    language: [clean(v.language, 10)].filter(Boolean),
    openUrl: clean(v.previewLink, 500) ||
      `https://books.google.com/books?id=${encodeURIComponent(item.id)}`,
    coverUrl: clean(v.imageLinks?.thumbnail, 500)
      .replace(/^http:/, "https:"),
    canReadOnline: view === "ALL_PAGES" || view === "PARTIAL",
    downloadAllowed: downloadLinks.length > 0,
    downloadLinks,
    accessNote: downloadLinks.length
      ? "Google Books yuklab olish havolasini berdi."
      : "Ko‘rish yoki yuklab olish imkoniyati manba cheklovlariga bog‘liq."
  };
}

async function searchBooks(query) {
  const q = clean(query, 160);

  if (q.length < 2) {
    return {
      books: [],
      message: "Kamida 2 ta belgi kiriting."
    };
  }

  if (blocked([q])) {
    return {
      books: [],
      blocked: true,
      message: "Bu mavzu kutubxona qoidalariga ko‘ra qidiruvdan chiqarilgan."
    };
  }

  const enc = encodeURIComponent(q);

  const responses = await Promise.allSettled([
    getJson(
      `https://openlibrary.org/search.json?q=${enc}&limit=20&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext`
    ),
    getJson(
      `https://www.googleapis.com/books/v1/volumes?q=${enc}&maxResults=20&printType=books`
    )
  ]);

  const all = [];

  if (responses[0].status === "fulfilled") {
    for (const doc of responses[0].value.docs || []) {
      const book = fromOpenLibrary(doc);

      if (
        book.title &&
        !blocked([book.title, book.author, ...book.subjects])
      ) {
        all.push(book);
      }
    }
  }

  if (responses[1].status === "fulfilled") {
    for (const item of responses[1].value.items || []) {
      const book = fromGoogleBooks(item);

      if (
        book.title &&
        !blocked([
          book.title,
          book.author,
          ...book.subjects,
          book.description
        ])
      ) {
        all.push(book);
      }
    }
  }

  const seen = new Set();
  const books = [];

  for (const book of all) {
    const key = (
      book.title + "|" + book.author
    ).toLowerCase();

    if (!seen.has(key)) {
      seen.add(key);
      books.push(book);
    }
  }

  return {
    books: books.slice(0, 30),
    sources: [
      {
        name: "Open Library",
        url: "https://openlibrary.org/"
      },
      {
        name: "Google Books",
        url: "https://books.google.com/"
      }
    ],
    note: "Natijalar avtomatik filtrlandi. Kitobning mazmuni va foydalanish huquqini asl manbada tekshiring."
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

const userKey = id => "idrox:library:" + hash(id);

export default async function handler(req, res) {
  Object.entries(CORS).forEach(([key, value]) => {
    res.setHeader(key, value);
  });

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  try {
    const body = req.method === "GET"
      ? req.query
      : (req.body || {});

    const action = clean(body.action || "search", 30).toLowerCase();

    if (action === "search") {
      const result = await searchBooks(body.q || body.query || "");
      return send(res, 200, result);
    }

    if (req.method !== "POST") {
      return send(res, 405, {
        error: "Bu amal uchun POST kerak."
      });
    }

    if (action === "save") {
      const uid = clean(body.userId, 120);
      const book = body.book;
      const days = Math.max(
        1,
        Math.min(30, Number(body.days) || 7)
      );

      if (
        !uid ||
        !book ||
        !clean(book.id, 180) ||
        !clean(book.title, 240)
      ) {
        return send(res, 400, {
          error: "userId va kitob ma’lumoti kerak."
        });
      }

      if (blocked([
        book.title,
        book.author,
        ...(book.subjects || [])
      ])) {
        return send(res, 403, {
          error: "Bu kitob kutubxona qoidalariga mos emas."
        });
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
        `${userKey(uid)}:${clean(book.id, 180)}`,
        JSON.stringify(entry),
        "EX",
        days * 86400
      );

      return send(res, 200, {
        saved: true,
        book: entry
      });
    }

    if (action === "list") {
      const uid = clean(body.userId, 120);

      if (!uid) {
        return send(res, 400, {
          error: "userId kerak."
        });
      }

      const keys = await redis(
        "KEYS",
        `${userKey(uid)}:*`
      );

      if (!Array.isArray(keys) || !keys.length) {
        return send(res, 200, { books: [] });
      }

      const values = await Promise.all(
        keys.map(key => redis("GET", key))
      );

      const books = values
        .filter(Boolean)
        .map(value => {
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
        return send(res, 400, {
          error: "userId va bookId kerak."
        });
      }

      await redis(
        "DEL",
        `${userKey(uid)}:${id}`
      );

      return send(res, 200, { deleted: true });
    }

    return send(res, 400, {
      error: "Noma’lum amal: search, save, list, delete."
    });

  } catch (error) {
    console.error("IDROX LIBRARY ERROR:", error);

    return send(res, error.status || 500, {
      error: error.message || "Kutubxona serverida xatolik.",
      code: error.status === 503
        ? "STORAGE_NOT_CONFIGURED"
        : "LIBRARY_ERROR"
    });
  }
  }
                  
