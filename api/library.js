// IDROX AI — Kutubxona API (Vercel Serverless Function)
// GET  /api/library?action=search&q=biology
// POST { action:"search", q:"biology" }
// POST { action:"save", userId:"...", days:7, book:{...} }
// POST { action:"list", userId:"..." }
// POST { action:"delete", userId:"...", bookId:"..." }
//
// Qidiruv Open Library va Google Books orqali ishlaydi.
// Qidiruv uchun alohida API kaliti kerak emas.
// Kitoblarni saqlash uchun ixtiyoriy Upstash Redis kalitlari kerak.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400"
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" }
});

const clean = (value, max = 180) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

// Qo'shib yozilgan so'zlarni ajratadi: "DestinationB2" -> "Destination B2"
function normalizeQuery(raw) {
  return clean(raw, 160)
    .replace(/([a-zA-Z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-zA-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

const blockedTerms = [
  "religion", "religious", "islam", "islamic", "muslim", "quran", "koran",
  "hadith", "bible", "christian", "christianity", "judaism", "jewish",
  "hindu", "hinduism", "buddhism", "buddhist", "tafsir", "fiqh",
  "theology", "prayer", "worship", "diniy", "dini", "islom", "islomiy",
  "qur'on", "quron", "hadis", "bibliya", "xristian", "yahudiy",
  "buddizm", "hinduizm", "dinshunoslik", "politics", "political",
  "politician", "government", "election", "parliament", "president",
  "party politics", "ideology", "communism", "socialism", "nationalism",
  "fascism", "democracy", "geopolitics", "siyosat", "siyosiy", "saylov",
  "parlament", "prezident", "hukumat", "mafkur", "kommunizm",
  "sotsializm", "fashizm", "terrorism", "terrorist propaganda",
  "violent extremism", "extremist propaganda", "terrorizm", "ekstremizm"
];

function blocked(parts) {
  const value = parts.filter(Boolean).join(" ").toLowerCase();
  return blockedTerms.some(term => value.includes(term));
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
    headers: { "User-Agent": "IDROX-AI-Library/1.2" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) {
    throw new Error("Kitob manbasi javob bermadi: " + response.status);
  }
  return response.json();
}

function fromOpenLibrary(item) {
  const title = clean(item.title, 240);
  const author = clean((item.author_name || []).join(", "));
  const subjects = (item.subject || []).slice(0, 15).map(x => clean(x, 100));
  const access = clean(item.ebook_access, 40);
  const key = clean(item.key, 120);
  const iaId = Array.isArray(item.ia) && item.ia.length > 0 ? clean(item.ia[0], 120) : "";

  const openUrl = iaId && (item.has_fulltext || access === "public" || access === "borrowable")
    ? `https://archive.org/details/${encodeURIComponent(iaId)}`
    : (key ? "https://openlibrary.org" + key : "");

  return {
    id: "ol_" + hash(key || title + author),
    source: "Open Library",
    title,
    author,
    year: item.first_publish_year || null,
    subjects,
    language: (item.language || []).slice(0, 8),
    openUrl,
    coverUrl: item.cover_i
      ? `https://covers.openlibrary.org/b/id/${item.cover_i}-M.jpg`
      : "",
    canReadOnline: Boolean(
      item.has_fulltext || access === "public" || access === "borrowable"
    ),
    downloadAllowed: access === "public",
    accessNote: access === "public"
      ? "Manbada ochiq kirish belgisi bor; foydalanish huquqini manbaning o‘zida tekshiring."
      : access === "borrowable"
        ? "Faqat manba ruxsat bergan qarzga olish/o‘qish tartibida."
        : "Bu nusxaning onlayn o‘qish imkoniyati cheklangan bo‘lishi mumkin. Boshqa nashrlarini tekshiring."
  };
}

function fromGoogleBooks(item) {
  const info = item.volumeInfo || {};
  const access = item.accessInfo || {};
  const title = clean(info.title, 240);
  const links = [];

  if (access.pdf?.isAvailable && access.pdf.downloadLink) {
    links.push({ format: "PDF", url: access.pdf.downloadLink });
  }
  if (access.epub?.isAvailable && access.epub.downloadLink) {
    links.push({ format: "EPUB", url: access.epub.downloadLink });
  }

  const view = clean(access.viewability, 40);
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
    openUrl,
    coverUrl: clean(info.imageLinks?.thumbnail, 500).replace(/^http:/, "https:"),
    canReadOnline: view === "ALL_PAGES" || view === "PARTIAL",
    downloadAllowed: links.length > 0,
    downloadLinks: links,
    accessNote: links.length
      ? "Google Books PDF/EPUB havolasini berdi."
      : view === "NO_PAGES"
        ? "Kitob sahifalari ochiq emas; boshqa nashrini qidiring."
        : "Ko‘rish yoki yuklab olish imkoniyati manba cheklovlariga bog‘liq."
  };
}

// O'zbekcha fan nomlari va mashhur o'quv qo'llanmalar uchun qidiruv atamalari
function makeSearchTerms(query) {
  const normalized = query.toLowerCase().replace(/\s+/g, " ").trim();
  const terms = [query];

  const dictionary = [
    { keys: ["destination b2"], values: ["Destination B2 grammar vocabulary", "Destination B2"] },
    { keys: ["destination c1", "destination c2"], values: ["Destination C1 C2 grammar vocabulary"] },
    { keys: ["destination b1"], values: ["Destination B1 grammar vocabulary"] },
    { keys: ["murphy", "grammar in use"], values: ["English Grammar in Use Raymond Murphy"] },
    { keys: ["ielts"], values: ["IELTS academic preparation"] },
    { keys: ["odam anatomiyasi", "inson anatomiyasi"], values: ["human anatomy", "anatomy textbook"] },
    { keys: ["anatomiya"], values: ["human anatomy textbook"] },
    { keys: ["ingliz grammatikasi", "ingliz tili grammatikasi"], values: ["English grammar", "English grammar textbook"] },
    { keys: ["ingliz tili"], values: ["English language learning", "English language textbook"] },
    { keys: ["biologiya"], values: ["biology textbook"] },
    { keys: ["kimyo"], values: ["chemistry textbook"] },
    { keys: ["fizika"], values: ["physics textbook"] },
    { keys: ["matematika"], values: ["mathematics textbook", "math textbook"] },
    { keys: ["tarix"], values: ["history textbook"] },
    { keys: ["geografiya"], values: ["geography textbook"] },
    { keys: ["informatika"], values: ["computer science textbook"] },
    { keys: ["dasturlash"], values: ["programming textbook"] },
    { keys: ["adabiyot"], values: ["literature textbook"] },
    { keys: ["iqtisodiyot"], values: ["economics textbook"] },
    { keys: ["fonetika"], values: ["phonetics textbook"] },
    { keys: ["tilshunoslik"], values: ["linguistics textbook"] },
    { keys: ["psixologiya"], values: ["psychology textbook"] },
    { keys: ["tibbiyot"], values: ["medicine textbook"] }
  ];

  for (const entry of dictionary) {
    if (entry.keys.some(key => normalized.includes(key))) {
      terms.push(...entry.values);
    }
  }

  return [...new Set(terms)].slice(0, 3);
}

function relevance(book, query) {
  const q = query.toLowerCase();
  const title = (book.title || "").toLowerCase();
  const author = (book.author || "").toLowerCase();
  const subjects = (book.subjects || []).join(" ").toLowerCase();
  const description = (book.description || "").toLowerCase();
  const tokens = [...new Set(q.split(/[^\p{L}\p{N}]+/u).filter(x => x.length > 1))];

  let score = 0;
  if (title === q) score += 30;
  else if (title.includes(q)) score += 18;

  for (const token of tokens) {
    if (title.includes(token)) score += 6;
    if (subjects.includes(token)) score += 3;
    if (description.includes(token)) score += 1;
    if (author.includes(token)) score += 1;
  }

  if (book.canReadOnline) score += 2;
  return score;
}

async function search(queryValue) {
  const query = normalizeQuery(queryValue);

  if (query.length < 2) {
    return { books: [], totalFound: 0, message: "Kamida 2 ta belgi kiriting." };
  }

  if (blocked([query])) {
    return {
      books: [],
      totalFound: 0,
      blocked: true,
      message: "Bu mavzu kutubxona qoidalariga ko‘ra qidiruvdan chiqarilgan."
    };
  }

  const terms = makeSearchTerms(query);
  const jobs = [];

  for (const term of terms) {
    const encoded = encodeURIComponent(term);
    jobs.push({
      source: "openlibrary",
      promise: getJson(
        `https://openlibrary.org/search.json?q=${encoded}&limit=20&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`
      )
    });
    jobs.push({
      source: "google",
      promise: getJson(
        `https://www.googleapis.com/books/v1/volumes?q=${encoded}&maxResults=20&printType=books`
      )
    });
  }

  const responses = await Promise.allSettled(jobs.map(job => job.promise));
  const collected = [];
  let successfulRequests = 0;

  for (let i = 0; i < responses.length; i++) {
    const response = responses[i];
    if (response.status !== "fulfilled") continue;
    successfulRequests++;

    if (jobs[i].source === "openlibrary") {
      for (const item of response.value.docs || []) {
        const book = fromOpenLibrary(item);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else {
      for (const item of response.value.items || []) {
        const book = fromGoogleBooks(item);
        if (book.title && !blocked([
          book.title, book.author, ...book.subjects, book.description
        ])) {
          collected.push(book);
        }
      }
    }
  }

  if (!successfulRequests) {
    const error = new Error(
      "Open Library va Google Books hozir javob bermadi. Internetni tekshirib, birozdan keyin qayta urinib ko‘ring."
    );
    error.status = 502;
    throw error;
  }

  const unique = [];
  const seen = new Set();

  for (const book of collected) {
    const key = (book.title + "|" + book.author).toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(book);
  }

  unique.sort((a, b) =>
    relevance(b, query) - relevance(a, query) ||
    Number(b.canReadOnline) - Number(a.canReadOnline) ||
    String(a.title).localeCompare(String(b.title))
  );

  return {
    books: unique.slice(0, 40),
    totalFound: unique.length,
    message: unique.length === 0
      ? "Bu so‘rov bo‘yicha kitob topilmadi. Boshqa kalit so‘z bilan urinib ko‘ring."
      : "",
    sources: [
      { name: "Open Library", url: "https://openlibrary.org/" },
      { name: "Google Books", url: "https://books.google.com/" }
    ],
    note: "Natijalar bir nechta qidiruv va manbadan yig‘ildi. Onlayn o‘qish yoki yuklab olish imkoniyati har bir kitob sahifasida tekshiriladi."
  };
}

async function redis(command, ...args) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    const error = new Error("Saqlash bazasi ulanmagan: Upstash Redis kalitlari kerak.");
    error.status = 503;
    throw error;
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify([command, ...args]),
    signal: AbortSignal.timeout(10000)
  });

  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error || "Saqlash bazasi xatosi.");
  }
  return data.result;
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
      return json({ success: true, ...(await search(body.q || body.query || "")) });
    }

    if (req.method !== "POST") {
      return json({ error: "Bu amal uchun POST kerak." }, 405);
    }

    if (action === "save") {
      const userId = clean(body.userId, 120);
      const book = body.book;
      const days = Math.max(1, Math.min(30, Number(body.days) || 7));

      if (!userId || !book || !clean(book.id, 180) || !clean(book.title, 240)) {
        return json({ error: "userId va kitob ma’lumoti kerak." }, 400);
      }
      if (blocked([book.title, book.author, ...(book.subjects || [])])) {
        return json({ error: "Bu kitob kutubxona qoidalariga mos emas." }, 403);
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
      return json({ saved: true, book: entry });
    }

    if (action === "list") {
      const userId = clean(body.userId, 120);
      if (!userId) return json({ error: "userId kerak." }, 400);

      const keys = await redis("KEYS", `${userKey(userId)}:*`);
      if (!Array.isArray(keys) || !keys.length) return json({ books: [] });

      const values = await Promise.all(keys.map(key => redis("GET", key)));
      return json({
        books: values.filter(Boolean).map(value => {
          try { return JSON.parse(value); } catch { return null; }
        }).filter(Boolean)
      });
    }

    if (action === "delete") {
      const userId = clean(body.userId, 120);
      const bookId = clean(body.bookId, 180);
      if (!userId || !bookId) {
        return json({ error: "userId va bookId kerak." }, 400);
      }

      await redis("DEL", `${userKey(userId)}:${bookId}`);
      return json({ deleted: true });
    }

    return json({ error: "Noma’lum amal: search, save, list, delete." }, 400);

  } catch (error) {
    console.error("IDROX library API:", error);
    return json({
      error: error.message || "Kutubxona serverida xatolik.",
      code: error.status === 503 ? "STORAGE_NOT_CONFIGURED" : "LIBRARY_ERROR"
    }, error.status || 500);
  }
}
