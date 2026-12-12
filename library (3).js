// IDROX AI — Kutubxona API (Vercel Edge Function)
// GET  /api/library?action=search&q=biology
// POST { action:"search", q:"biology" }
// POST { action:"save", userId:"...", days:7, book:{...} }
// POST { action:"list", userId:"..." }
// POST { action:"delete", userId:"...", bookId:"..." }
//
// Bir vaqtning o'zida 6 ta ochiq kitob/ilmiy manbadan qidiradi (API kalitsiz):
// 1. Open Library (openlibrary.org)
// 2. Google Books (googleapis.com)
// 3. Gutendex / Project Gutenberg (gutendex.com)
// 4. OpenAlex (api.openalex.org — ochiq PDF darslik va ilmiy kitoblar)
// 5. Internet Archive (archive.org)
// 6. Crossref (api.crossref.org — akademik kitoblar katalogi)

export const config = {
  runtime: "edge"
};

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

async function getJson(url, timeoutMs = 6500) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "IDROX-AI-Library/2.0 (mailto:support@idrox.ai)",
      "Accept": "application/json"
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    throw new Error("Manba javob bermadi: " + response.status);
  }
  return response.json();
}

// 1. Open Library parser
function fromOpenLibrary(item) {
  const title = clean(item.title, 240);
  const author = clean((item.author_name || []).join(", "));
  const subjects = (item.subject || []).slice(0, 15).map(x => clean(x, 100));
  const access = clean(item.ebook_access, 40);
  const key = clean(item.key, 120);
  const iaId = Array.isArray(item.ia) && item.ia.length > 0 ? clean(item.ia[0], 120) : "";

  const canRead = Boolean(item.has_fulltext || access === "public" || access === "borrowable");
  const openUrl = iaId && canRead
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
    canReadOnline: canRead,
    downloadAllowed: access === "public",
    downloadLinks: [],
    accessNote: access === "public"
      ? "Open Library / Internet Archive da ochiq kirish mavjud."
      : access === "borrowable"
        ? "Open Library da onlayn o‘qish / qarzga olish imkoni bor."
        : "Manba sahifasida mavjud nashrlarni tekshiring."
  };
}

// 2. Google Books parser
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
      ? "Google Books ochiq PDF/EPUB havolasini taqdim etgan."
      : view === "NO_PAGES"
        ? "Kitob sahifalari yopiq; boshqa nashrini tekshiring."
        : "Google Books da qisman yoki to‘liq ko‘rish mumkin."
  };
}

// 3. Gutendex (Project Gutenberg) parser
function fromGutendex(item) {
  const title = clean(item.title, 240);
  const authors = (item.authors || []).map(a => clean(a.name, 80)).filter(Boolean);
  const formats = item.formats || {};
  const links = [];

  if (formats["application/epub+zip"]) {
    links.push({ format: "EPUB", url: formats["application/epub+zip"] });
  }
  if (formats["application/pdf"]) {
    links.push({ format: "PDF", url: formats["application/pdf"] });
  }
  if (formats["text/plain; charset=utf-8"] || formats["text/plain"]) {
    links.push({ format: "TXT", url: formats["text/plain; charset=utf-8"] || formats["text/plain"] });
  }

  const readUrl = formats["text/html"] ||
    formats["text/html; charset=utf-8"] ||
    `https://www.gutenberg.org/ebooks/${item.id}`;

  return {
    id: "gt_" + String(item.id || hash(title)),
    source: "Project Gutenberg",
    title,
    author: clean(authors.join(", ")),
    year: null,
    subjects: (item.subjects || []).slice(0, 10).map(x => clean(x, 100)),
    language: (item.languages || []).slice(0, 5),
    openUrl: readUrl,
    coverUrl: clean(formats["image/jpeg"], 500),
    canReadOnline: true,
    downloadAllowed: true,
    downloadLinks: links,
    accessNote: "Project Gutenberg — 100% bepul va ochiq elektron kitob."
  };
}

// 4. OpenAlex parser (ochiq ilmiy kitoblar va darsliklar PDF bilan)
function fromOpenAlex(item) {
  const title = clean(item.title || item.display_name, 240);
  const authors = (item.authorships || [])
    .slice(0, 5)
    .map(a => clean(a.author?.display_name, 80))
    .filter(Boolean);

  const pdfUrl = clean(item.best_oa_location?.pdf_url || item.open_access?.oa_url, 500);
  const landingUrl = clean(item.best_oa_location?.landing_page_url || item.id, 500);
  const links = pdfUrl ? [{ format: "PDF", url: pdfUrl }] : [];
  const concepts = (item.concepts || []).slice(0, 8).map(c => clean(c.display_name, 80));

  return {
    id: "oa_" + hash(item.id || title),
    source: "OpenAlex (Open Access)",
    title,
    author: clean(authors.join(", ")),
    year: item.publication_year || null,
    subjects: concepts,
    language: item.language ? [clean(item.language, 10)] : [],
    openUrl: pdfUrl || landingUrl,
    coverUrl: "",
    canReadOnline: Boolean(pdfUrl || item.open_access?.is_oa),
    downloadAllowed: Boolean(pdfUrl),
    downloadLinks: links,
    accessNote: pdfUrl
      ? "OpenAlex orqali bepul va qonuniy PDF havola topildi."
      : "Ochiq akademik manba sahifasi."
  };
}

// 5. Internet Archive parser
function fromInternetArchive(doc) {
  const identifier = clean(doc.identifier, 140);
  const title = clean(Array.isArray(doc.title) ? doc.title[0] : doc.title, 240);
  const creator = Array.isArray(doc.creator) ? doc.creator.join(", ") : doc.creator;
  const subjects = Array.isArray(doc.subject)
    ? doc.subject.slice(0, 10).map(x => clean(x, 100))
    : (doc.subject ? [clean(doc.subject, 100)] : []);

  return {
    id: "ia_" + hash(identifier || title),
    source: "Internet Archive",
    title,
    author: clean(creator, 180),
    year: clean(String(doc.year || ""), 20) || null,
    subjects,
    language: Array.isArray(doc.language) ? doc.language.slice(0, 5) : [],
    openUrl: identifier ? `https://archive.org/details/${encodeURIComponent(identifier)}` : "",
    coverUrl: identifier ? `https://archive.org/services/img/${encodeURIComponent(identifier)}` : "",
    canReadOnline: true,
    downloadAllowed: true,
    downloadLinks: identifier
      ? [{ format: "ARCHIVE", url: `https://archive.org/details/${encodeURIComponent(identifier)}` }]
      : [],
    accessNote: "Internet Archive da onlayn o‘qish va mavjud formatlarda ko‘rish mumkin."
  };
}

// 6. Crossref parser (akademik nashriyotlar kitoblari)
function fromCrossref(item) {
  const title = clean(Array.isArray(item.title) ? item.title[0] : item.title, 240);
  const authors = (item.author || [])
    .slice(0, 5)
    .map(a => clean([a.given, a.family].filter(Boolean).join(" "), 80))
    .filter(Boolean);
  const year = item.published?.["date-parts"]?.[0]?.[0] || null;
  const url = clean(item.URL, 500);

  return {
    id: "cr_" + hash(item.DOI || title),
    source: "Crossref Books",
    title,
    author: clean(authors.join(", ")),
    year,
    subjects: (item.subject || []).slice(0, 8).map(x => clean(x, 80)),
    language: [],
    openUrl: url,
    coverUrl: "",
    canReadOnline: false,
    downloadAllowed: false,
    downloadLinks: [],
    accessNote: "Rasmiy akademik katalog yozuvi (DOI orqali manbaga o‘tish)."
  };
}

// O'zbekcha va xalqaro o'quv atamalarini eng aniq qidiruv so'zlariga o'giradi
function resolveSearchTerms(query) {
  const normalized = query.toLowerCase().replace(/\s+/g, " ").trim();

  const dictionary = [
    { keys: ["destination b2"], primary: "Destination B2 grammar vocabulary", secondary: "Destination B2" },
    { keys: ["destination c1", "destination c2"], primary: "Destination C1 C2 grammar vocabulary", secondary: "Destination C1" },
    { keys: ["destination b1"], primary: "Destination B1 grammar vocabulary", secondary: "Destination B1" },
    { keys: ["murphy", "grammar in use"], primary: "English Grammar in Use Raymond Murphy", secondary: "Essential Grammar in Use" },
    { keys: ["ielts"], primary: "IELTS academic preparation", secondary: "IELTS practice" },
    { keys: ["odam anatomiyasi", "inson anatomiyasi"], primary: "human anatomy", secondary: "anatomy textbook" },
    { keys: ["anatomiya"], primary: "human anatomy", secondary: "anatomy" },
    { keys: ["ingliz grammatikasi", "ingliz tili grammatikasi"], primary: "English grammar", secondary: "English grammar textbook" },
    { keys: ["ingliz tili"], primary: "English language learning", secondary: "English textbook" },
    { keys: ["biologiya"], primary: "biology textbook", secondary: "biology" },
    { keys: ["kimyo"], primary: "chemistry textbook", secondary: "chemistry" },
    { keys: ["fizika"], primary: "physics textbook", secondary: "physics" },
    { keys: ["matematika"], primary: "mathematics textbook", secondary: "calculus algebra" },
    { keys: ["tarix"], primary: "world history textbook", secondary: "history" },
    { keys: ["geografiya"], primary: "geography textbook", secondary: "geography" },
    { keys: ["informatika"], primary: "computer science textbook", secondary: "computer science" },
    { keys: ["dasturlash"], primary: "programming textbook", secondary: "python javascript" },
    { keys: ["adabiyot"], primary: "world literature", secondary: "literature" },
    { keys: ["iqtisodiyot"], primary: "economics textbook", secondary: "economics" },
    { keys: ["fonetika"], primary: "phonetics linguistics", secondary: "phonetics" },
    { keys: ["tilshunoslik"], primary: "linguistics textbook", secondary: "linguistics" },
    { keys: ["psixologiya"], primary: "psychology textbook", secondary: "psychology" },
    { keys: ["tibbiyot"], primary: "medical textbook", secondary: "clinical medicine" }
  ];

  for (const entry of dictionary) {
    if (entry.keys.some(key => normalized.includes(key))) {
      return {
        primary: entry.primary,
        secondary: entry.secondary,
        original: query
      };
    }
  }

  return {
    primary: query,
    secondary: query,
    original: query
  };
}

function relevance(book, originalQuery, primaryTerm) {
  const queries = [originalQuery.toLowerCase(), primaryTerm.toLowerCase()];
  const title = (book.title || "").toLowerCase();
  const author = (book.author || "").toLowerCase();
  const subjects = (book.subjects || []).join(" ").toLowerCase();
  const description = (book.description || "").toLowerCase();

  let score = 0;

  for (const q of queries) {
    if (!q) continue;
    if (title === q) score += 35;
    else if (title.includes(q)) score += 20;

    const tokens = [...new Set(q.split(/[^\p{L}\p{N}]+/u).filter(x => x.length > 1))];
    for (const token of tokens) {
      if (title.includes(token)) score += 6;
      if (subjects.includes(token)) score += 3;
      if (description.includes(token)) score += 1;
      if (author.includes(token)) score += 1;
    }
  }

  // Bepul PDF yoki onlayn o'qish imkoni bor kitoblarga ustunlik berish
  if (book.downloadAllowed) score += 8;
  if (book.canReadOnline) score += 4;
  if (book.coverUrl) score += 1;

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

  const { primary, secondary, original } = resolveSearchTerms(query);
  const encPrimary = encodeURIComponent(primary);
  const encSecondary = encodeURIComponent(secondary);

  // 6 ta manbadan bir vaqtda parallel qidiruv
  const jobs = [
    {
      source: "openlibrary",
      promise: getJson(
        `https://openlibrary.org/search.json?q=${encPrimary}&limit=18&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`
      )
    },
    {
      source: "google",
      promise: getJson(
        `https://www.googleapis.com/books/v1/volumes?q=${encPrimary}&maxResults=18&printType=books`
      )
    },
    {
      source: "gutendex",
      promise: getJson(
        `https://gutendex.com/books/?search=${encSecondary}`
      )
    },
    {
      source: "openalex",
      promise: getJson(
        `https://api.openalex.org/works?search=${encPrimary}&filter=type:book,is_oa:true&per-page=15`
      )
    },
    {
      source: "archive",
      promise: getJson(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${primary}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=15&page=1&output=json`
      )
    },
    {
      source: "crossref",
      promise: getJson(
        `https://api.crossref.org/works?query.bibliographic=${encPrimary}&filter=type:book&rows=12`
      )
    }
  ];

  // Agar foydalanuvchi o'zbekcha atama kiritgan bo'lsa, asl so'rov bo'yicha ham Open Library da qidiramiz
  if (original.toLowerCase() !== primary.toLowerCase()) {
    jobs.push({
      source: "openlibrary",
      promise: getJson(
        `https://openlibrary.org/search.json?q=${encodeURIComponent(original)}&limit=10&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`
      )
    });
  }

  const responses = await Promise.allSettled(jobs.map(job => job.promise));
  const collected = [];
  let successfulRequests = 0;

  for (let i = 0; i < responses.length; i++) {
    const res = responses[i];
    if (res.status !== "fulfilled" || !res.value) continue;
    successfulRequests++;

    const src = jobs[i].source;

    if (src === "openlibrary") {
      for (const item of res.value.docs || []) {
        const book = fromOpenLibrary(item);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else if (src === "google") {
      for (const item of res.value.items || []) {
        const book = fromGoogleBooks(item);
        if (book.title && !blocked([book.title, book.author, ...book.subjects, book.description])) {
          collected.push(book);
        }
      }
    } else if (src === "gutendex") {
      for (const item of (res.value.results || []).slice(0, 12)) {
        const book = fromGutendex(item);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else if (src === "openalex") {
      for (const item of res.value.results || []) {
        const book = fromOpenAlex(item);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else if (src === "archive") {
      for (const doc of res.value.response?.docs || []) {
        const book = fromInternetArchive(doc);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else if (src === "crossref") {
      for (const item of res.value.message?.items || []) {
        const book = fromCrossref(item);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    }
  }

  if (!successfulRequests) {
    const error = new Error(
      "Kutubxona manbalari hozir javob bermadi. Internetni tekshirib, birozdan keyin qayta urinib ko‘ring."
    );
    error.status = 502;
    throw error;
  }

  // Dublikatlarni tozalash (bepul/PDF nusxasi borini saqlab qolish)
  const byKey = new Map();

  for (const book of collected) {
    const key = (book.title + "|" + book.author).toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key) continue;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, book);
    } else if (
      (book.downloadAllowed && !existing.downloadAllowed) ||
      (book.canReadOnline && !existing.canReadOnline)
    ) {
      byKey.set(key, {
        ...existing,
        ...book,
        coverUrl: book.coverUrl || existing.coverUrl
      });
    }
  }

  const unique = Array.from(byKey.values());

  unique.sort((a, b) =>
    relevance(b, original, primary) - relevance(a, original, primary) ||
    Number(b.downloadAllowed) - Number(a.downloadAllowed) ||
    Number(b.canReadOnline) - Number(a.canReadOnline) ||
    String(a.title).localeCompare(String(b.title))
  );

  return {
    books: unique.slice(0, 50),
    totalFound: unique.length,
    message: unique.length === 0
      ? "Bu so‘rov bo‘yicha kitob topilmadi. Boshqa kalit so‘z bilan urinib ko‘ring."
      : "",
    sources: [
      { name: "Open Library", url: "https://openlibrary.org/" },
      { name: "Google Books", url: "https://books.google.com/" },
      { name: "Project Gutenberg", url: "https://www.gutenberg.org/" },
      { name: "OpenAlex", url: "https://openalex.org/" },
      { name: "Internet Archive", url: "https://archive.org/" },
      { name: "Crossref", url: "https://www.crossref.org/" }
    ],
    note: "Natijalar 6 ta xalqaro ochiq kutubxona va ilmiy bazadan yig‘ildi. Bepul PDF va onlayn o‘qish imkoni bor kitoblar yuqoriga chiqarildi."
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
