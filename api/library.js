

// IDROX AI — Kutubxona API (Vercel Serverless Function)
// GET /api/library?action=search&q=biology
// POST {action:"search",q:"biology"}
// POST {action:"save",userId:"...",days:7,book:{...}}
// POST {action:"list",userId:"..."}
// POST {action:"delete",userId:"...",bookId:"..."}
// Saqlash uchun: UPSTASH_REDIS_REST_URL va UPSTASH_REDIS_REST_TOKEN

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" }
});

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
  return blockedTerms.some(t => s.includes(t));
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
  const r = await fetch(url, {
    headers: { "User-Agent": "IDROX-AI-Library/1.0" }
  });
  if (!r.ok) throw new Error("Kitob manbasi javob bermadi: " + r.status);
  return r.json();
}

function fromOpenLibrary(d) {
  const title = clean(d.title, 240);
  const author = clean((d.author_name || []).join(", "));
  const subjects = (d.subject || []).slice(0, 15).map(x => clean(x, 100));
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
      d.has_fulltext || access === "public" || access === "borrowable"
    ),
    downloadAllowed: access === "public",
    accessNote: access === "public"
      ? "Manbada ochiq kirish belgisi bor; huquqni manbaning o‘zida tekshiring."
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
  const subjects = (v.categories || []).slice(0, 15).map(x => clean(x, 100));
  const links = [];

  if (a.pdf?.isAvailable && a.pdf.downloadLink) {
    links.push({ format: "PDF", url: a.pdf.downloadLink });
  }
  if (a.epub?.isAvailable && a.epub.downloadLink) {
    links.push({ format: "EPUB", url: a.epub.downloadLink });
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
    coverUrl: clean(v.imageLinks?.thumbnail, 500).replace(/^http:/, "https:"),
    canReadOnline: view === "ALL_PAGES" || view === "PARTIAL",
    downloadAllowed: links.length > 0,
    downloadLinks: links,
    accessNote: links.length
      ? "Google Books yuklab olish havolasini berdi."
      : "Ko‘rish yoki yuklab olish imkoniyati manba cheklovlariga bog‘liq."
  };
}

async function search(q0) {
  const q = clean(q0, 160);

  if (q.length < 2) {
    return { books: [], message: "Kamida 2 ta belgi kiriting." };
  }

  if (blocked([q])) {
    return {
      books: [],
      blocked: true,
      message: "Bu mavzu kutubxona qoidalariga ko‘ra qidiruvdan chiqarilgan."
    };
  }

  const enc = encodeURIComponent(q);

  const results = await Promise.allSettled([
    getJson(
      `https://openlibrary.org/search.json?q=${enc}&limit=20&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext`
    ),
    getJson(
      `https://www.googleapis.com/books/v1/volumes?q=${enc}&maxResults=20&printType=books`
    )
  ]);

  const all = [];

  if (results[0].status === "fulfilled") {
    for (const d of results[0].value.docs || []) {
      const b = fromOpenLibrary(d);
      if (b.title && !blocked([b.title, b.author, ...b.subjects])) {
        all.push(b);
      }
    }
  }

  if (results[1].status === "fulfilled") {
    for (const d of results[1].value.items || []) {
      const b = fromGoogleBooks(d);
      if (b.title && !blocked([
        b.title, b.author, ...b.subjects, b.description
      ])) {
        all.push(b);
      }
    }
  }

  const seen = new Set();
  const books = [];

  for (const b of all) {
    const k = (b.title + "|" + b.author).toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      books.push(b);
    }
  }

  return {
    books: books.slice(0, 30),
    sources: [
      { name: "Open Library", url: "https://openlibrary.org/" },
      { name: "Google Books", url: "https://books.google.com/" }
    ],
    note: "Natijalar avtomatik filtrlandi. Filtr xatoga yo‘l qo‘yishi mumkin; kitob mazmuni va foydalanish huquqini manbaning o‘zida tekshiring."
  };
}

async function redis(cmd, ...args) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    const e = new Error(
      "Saqlash bazasi ulanmagan: Upstash Redis kalitlari kerak."
    );
    e.status = 503;
    throw e;
  }

  const r = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify([cmd, ...args])
  });

  const d = await r.json();

  if (!r.ok || d.error) {
    throw new Error(d.error || "Saqlash bazasi xatosi.");
  }

  return d.result;
}

const userKey = id => "idrox:library:" + hash(id);

export default async function handler(req) {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  try {
    const body = req.method === "GET"
      ? Object.fromEntries(new URL(req.url).searchParams.entries())
      : (req.body && typeof req.body === "object"
          ? req.body
          : await req.json().catch(() => ({})));

    const action = clean(body.action || "search", 30).toLowerCase();

    if (action === "search") {
      return json(await search(body.q || body.query || ""));
    }

    if (req.method !== "POST") {
      return json({ error: "Bu amal uchun POST kerak." }, 405);
    }

    if (action === "save") {
      const uid = clean(body.userId, 120);
      const b = body.book;
      const days = Math.max(1, Math.min(30, Number(body.days) || 7));

      if (!uid || !b || !clean(b.id, 180) || !clean(b.title, 240)) {
        return json({ error: "userId va kitob ma’lumoti kerak." }, 400);
      }

      if (blocked([b.title, b.author, ...(b.subjects || [])])) {
        return json({ error: "Bu kitob kutubxona qoidalariga mos emas." }, 403);
      }

      const now = Date.now();
      const entry = {
        ...b,
        savedAt: now,
        expiresAt: now + days * 86400000,
        days
      };

      await redis(
        "SET",
        `${userKey(uid)}:${clean(b.id, 180)}`,
        JSON.stringify(entry),
        "EX",
        days * 86400
      );

      return json({ saved: true, book: entry });
    }

    if (action === "list") {
      const uid = clean(body.userId, 120);

      if (!uid) return json({ error: "userId kerak." }, 400);

      const keys = await redis("KEYS", `${userKey(uid)}:*`);

      if (!Array.isArray(keys) || !keys.length) {
        return json({ books: [] });
      }

      const vals = await Promise.all(keys.map(k => redis("GET", k)));

      return json({
        books: vals
          .filter(Boolean)
          .map(v => {
            try { return JSON.parse(v); }
            catch { return null; }
          })
          .filter(Boolean)
      });
    }

    if (action === "delete") {
      const uid = clean(body.userId, 120);
      const id = clean(body.bookId, 180);

      if (!uid || !id) {
        return json({ error: "userId va bookId kerak." }, 400);
      }

      await redis("DEL", `${userKey(uid)}:${id}`);
      return json({ deleted: true });
    }

    return json({
      error: "Noma’lum amal: search, save, list, delete."
    }, 400);

  } catch (e) {
    return json({
      error: e.message || "Kutubxona serverida xatolik.",
      code: e.status === 503
        ? "STORAGE_NOT_CONFIGURED"
        : "LIBRARY_ERROR"
    }, e.status || 500);
  }
      }
    
