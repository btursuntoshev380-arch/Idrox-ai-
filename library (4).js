// IDROX AI — Kutubxona API (Vercel Edge Function)
// GET  /api/library?action=search&q=odam+anatomiyasi
// POST { action:"search", q:"odam anatomiyasi" }
// POST { action:"save", userId:"...", days:7, book:{...} }
// POST { action:"list", userId:"..." }
// POST { action:"delete", userId:"...", bookId:"..." }
//
// Bir vaqtning o'zida ham O'ZBEKCHA, ham XALQARO 7 ta ochiq manbadan qidiradi (API kalitsiz):
// 1. Open Library (umumiy + o'zbek tilidagi nashrlar: language:uzb)
// 2. Google Books (umumiy + o'zbek tilidagi nashrlar: langRestrict=uz)
// 3. Internet Archive (umumiy + o'zbek tilidagi kitoblar: language:(uzb OR Uzbek))
// 4. O'zbekcha Wikisource (uz.wikisource.org — o'zbek mumtoz va o'quv adabiyotlari)
// 5. OpenAlex (ochiq akademik darslik va ilmiy kitoblar bepul PDF bilan)
// 6. Gutendex / Project Gutenberg (bepul EPUB/PDF/HTML kitoblar)
// 7. Crossref (rasmiy akademik katalog)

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

// Lotin va kirill o'zbek yozuvi o'rtasida asosiy konvertatsiya (qidiruvni kengaytirish uchun)
function latinToCyrillicUz(text) {
  let s = text;
  const pairs = [
    [/o['‘’`ʻ]/gi, "ў"], [/g['‘’`ʻ]/gi, "ғ"], [/sh/gi, "ш"], [/ch/gi, "ч"],
    [/ng/gi, "нг"], [/ya/gi, "я"], [/yo/gi, "ё"], [/yu/gi, "ю"], [/ye/gi, "е"],
    [/a/gi, "а"], [/b/gi, "б"], [/d/gi, "д"], [/e/gi, "э"], [/f/gi, "ф"],
    [/g/gi, "г"], [/h/gi, "ҳ"], [/i/gi, "и"], [/j/gi, "ж"], [/k/gi, "к"],
    [/l/gi, "л"], [/m/gi, "м"], [/n/gi, "н"], [/o/gi, "о"], [/p/gi, "п"],
    [/q/gi, "қ"], [/r/gi, "р"], [/s/gi, "с"], [/t/gi, "т"], [/u/gi, "у"],
    [/v/gi, "в"], [/x/gi, "х"], [/y/gi, "й"], [/z/gi, "з"]
  ];
  for (const [re, rep] of pairs) s = s.replace(re, rep);
  return s;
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
      "User-Agent": "IDROX-AI-Library/3.0 (mailto:support@idrox.ai)",
      "Accept": "application/json"
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    throw new Error("Manba javob bermadi: " + response.status);
  }
  return response.json();
}

function isUzbekBook(book) {
  const langs = (book.language || []).map(x => String(x).toLowerCase());
  if (langs.some(l => l === "uz" || l === "uzb" || l.includes("uzbek") || l.includes("o'zbek") || l.includes("o‘zbek"))) {
    return true;
  }
  const text = `${book.title || ""} ${book.author || ""} ${book.description || ""}`.toLowerCase();
  return /(o['‘’`]zbek|darslik|qo['‘’`]llanma|kitob|anatomiyasi|biologiyasi|tarixi|adabiyoti|toshkent|ўзбек|дарслик|қўлланма|тошкент)/i.test(text);
}

// 1. Open Library parser
function fromOpenLibrary(item, forceUz = false) {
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

  const langs = (item.language || []).slice(0, 8);
  if (forceUz && !langs.includes("uzb")) langs.unshift("uzb");

  return {
    id: "ol_" + hash(key || title + author),
    source: forceUz ? "Open Library (O‘zbekcha)" : "Open Library",
    title,
    author,
    year: item.first_publish_year || null,
    subjects,
    language: langs,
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
        ? "Open Library da onlayn o‘qish imkoni bor."
        : "Manba sahifasida mavjud nashrlarni tekshiring."
  };
}

// 2. Google Books parser
function fromGoogleBooks(item, forceUz = false) {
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

  const langs = [clean(info.language, 10)].filter(Boolean);
  if (forceUz && !langs.includes("uz")) langs.unshift("uz");

  return {
    id: "gb_" + clean(item.id, 100),
    source: forceUz ? "Google Books (O‘zbekcha)" : "Google Books",
    title,
    author: clean((info.authors || []).join(", ")),
    year: clean(info.publishedDate, 20),
    subjects: (info.categories || []).slice(0, 15).map(x => clean(x, 100)),
    description: clean(info.description, 700),
    language: langs,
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

// 3. Internet Archive parser
function fromInternetArchive(doc, forceUz = false) {
  const identifier = clean(doc.identifier, 140);
  const title = clean(Array.isArray(doc.title) ? doc.title[0] : doc.title, 240);
  const creator = Array.isArray(doc.creator) ? doc.creator.join(", ") : doc.creator;
  const subjects = Array.isArray(doc.subject)
    ? doc.subject.slice(0, 10).map(x => clean(x, 100))
    : (doc.subject ? [clean(doc.subject, 100)] : []);

  const langs = Array.isArray(doc.language) ? doc.language.slice(0, 5) : [];
  if (forceUz && !langs.includes("uzb")) langs.unshift("uzb");

  return {
    id: "ia_" + hash(identifier || title),
    source: forceUz ? "Internet Archive (O‘zbekcha)" : "Internet Archive",
    title,
    author: clean(creator, 180),
    year: clean(String(doc.year || ""), 20) || null,
    subjects,
    language: langs,
    openUrl: identifier ? `https://archive.org/details/${encodeURIComponent(identifier)}` : "",
    coverUrl: identifier ? `https://archive.org/services/img/${encodeURIComponent(identifier)}` : "",
    canReadOnline: true,
    downloadAllowed: true,
    downloadLinks: identifier
      ? [{ format: "ARCHIVE", url: `https://archive.org/details/${encodeURIComponent(identifier)}` }]
      : [],
    accessNote: "Internet Archive da onlayn o‘qish va PDF/EPUB formatlarni yuklab olish mumkin."
  };
}

// 4. O'zbekcha Wikisource parser (uz.wikisource.org)
function fromUzWikisource(item) {
  const title = clean(item.title, 240);
  const snippet = clean(String(item.snippet || "").replace(/<[^>]*>/g, " "), 300);
  const url = `https://uz.wikisource.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

  return {
    id: "ws_" + hash(title),
    source: "O‘zbekcha Wikisource",
    title,
    author: "O‘zbek ochiq kutubxonasi",
    year: null,
    subjects: ["O‘zbek adabiyoti va manbalari"],
    description: snippet,
    language: ["uz"],
    openUrl: url,
    coverUrl: "",
    canReadOnline: true,
    downloadAllowed: true,
    downloadLinks: [],
    accessNote: "O‘zbek tilidagi bepul va ochiq matn (Wikisource)."
  };
}

// 5. Gutendex (Project Gutenberg) parser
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

// 6. OpenAlex parser (ochiq akademik darslik va ilmiy kitoblar PDF bilan)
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

// 7. Crossref parser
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
    accessNote: "Rasmiy akademik katalog yozuvi."
  };
}

// O'zbekcha va xalqaro atamalarni parallel qidiruv uchun tayyorlaydi
function resolveSearchTerms(query) {
  const normalized = query.toLowerCase().replace(/\s+/g, " ").trim();

  const dictionary = [
    { keys: ["destination b2"], enPrimary: "Destination B2 grammar vocabulary", enSecondary: "Destination B2" },
    { keys: ["destination c1", "destination c2"], enPrimary: "Destination C1 C2 grammar vocabulary", enSecondary: "Destination C1" },
    { keys: ["destination b1"], enPrimary: "Destination B1 grammar vocabulary", enSecondary: "Destination B1" },
    { keys: ["murphy", "grammar in use"], enPrimary: "English Grammar in Use Raymond Murphy", enSecondary: "Essential Grammar in Use" },
    { keys: ["ielts"], enPrimary: "IELTS academic preparation", enSecondary: "IELTS practice" },
    { keys: ["odam anatomiyasi", "inson anatomiyasi"], enPrimary: "human anatomy", enSecondary: "anatomy textbook" },
    { keys: ["anatomiya"], enPrimary: "human anatomy", enSecondary: "anatomy" },
    { keys: ["ingliz grammatikasi", "ingliz tili grammatikasi"], enPrimary: "English grammar", enSecondary: "English grammar textbook" },
    { keys: ["ingliz tili"], enPrimary: "English language learning", enSecondary: "English textbook" },
    { keys: ["biologiya"], enPrimary: "biology textbook", enSecondary: "biology" },
    { keys: ["kimyo"], enPrimary: "chemistry textbook", enSecondary: "chemistry" },
    { keys: ["fizika"], enPrimary: "physics textbook", enSecondary: "physics" },
    { keys: ["matematika"], enPrimary: "mathematics textbook", enSecondary: "calculus algebra" },
    { keys: ["tarix", "o'zbekiston tarixi", "o‘zbekiston tarixi"], enPrimary: "world history textbook", enSecondary: "history of Uzbekistan" },
    { keys: ["geografiya"], enPrimary: "geography textbook", enSecondary: "geography" },
    { keys: ["informatika"], enPrimary: "computer science textbook", enSecondary: "computer science" },
    { keys: ["dasturlash"], enPrimary: "programming textbook", enSecondary: "python javascript" },
    { keys: ["adabiyot", "o'zbek adabiyoti", "o‘zbek adabiyoti"], enPrimary: "world literature", enSecondary: "Uzbek literature" },
    { keys: ["iqtisodiyot"], enPrimary: "economics textbook", enSecondary: "economics" },
    { keys: ["fonetika"], enPrimary: "phonetics linguistics", enSecondary: "phonetics" },
    { keys: ["tilshunoslik"], enPrimary: "linguistics textbook", enSecondary: "linguistics" },
    { keys: ["psixologiya"], enPrimary: "psychology textbook", enSecondary: "psychology" },
    { keys: ["tibbiyot"], enPrimary: "medical textbook", enSecondary: "clinical medicine" }
  ];

  for (const entry of dictionary) {
    if (entry.keys.some(key => normalized.includes(key))) {
      return {
        uzQuery: query,
        uzCyrillic: latinToCyrillicUz(query),
        enPrimary: entry.enPrimary,
        enSecondary: entry.enSecondary
      };
    }
  }

  return {
    uzQuery: query,
    uzCyrillic: latinToCyrillicUz(query),
    enPrimary: query,
    enSecondary: query
  };
}

function relevance(book, uzQuery, enPrimary) {
  const queries = [uzQuery.toLowerCase(), enPrimary.toLowerCase()];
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

  // O'zbekcha kitoblar va bepul PDF/onlayn o'qish imkoni bor kitoblarga ustunlik berish
  if (isUzbekBook(book)) score += 14;
  if (book.downloadAllowed) score += 7;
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

  const { uzQuery, uzCyrillic, enPrimary, enSecondary } = resolveSearchTerms(query);
  const encUz = encodeURIComponent(uzQuery);
  const encEnPrimary = encodeURIComponent(enPrimary);
  const encEnSecondary = encodeURIComponent(enSecondary);

  // Ham O'zbekcha, ham xalqaro 7 ta ochiq manbadan bir vaqtda parallel qidiruv
  const jobs = [
    // O'ZBEKCHA QIDIRUVLAR (Lotin + Kirill + O'zbek tili filtri)
    {
      source: "archive_uz",
      promise: getJson(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`((${uzQuery}) OR (${uzCyrillic})) AND (language:(uzb OR Uzbek) OR subject:(Uzbek)) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=15&page=1&output=json`
      )
    },
    {
      source: "openlibrary_uz",
      promise: getJson(
        `https://openlibrary.org/search.json?q=${encUz}&language=uzb&limit=15&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`
      )
    },
    {
      source: "google_uz",
      promise: getJson(
        `https://www.googleapis.com/books/v1/volumes?q=${encUz}&langRestrict=uz&maxResults=15&printType=books`
      )
    },
    {
      source: "wikisource_uz",
      promise: getJson(
        `https://uz.wikisource.org/w/api.php?action=query&list=search&srsearch=${encUz}&srlimit=10&format=json&origin=*`
      )
    },

    // XALQARO OCHIQ MANBALAR (Darsliklar va bepul PDF)
    {
      source: "openlibrary",
      promise: getJson(
        `https://openlibrary.org/search.json?q=${encEnPrimary}&limit=15&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`
      )
    },
    {
      source: "google",
      promise: getJson(
        `https://www.googleapis.com/books/v1/volumes?q=${encEnPrimary}&maxResults=15&printType=books`
      )
    },
    {
      source: "openalex",
      promise: getJson(
        `https://api.openalex.org/works?search=${encEnPrimary}&filter=type:book,is_oa:true&per-page=12`
      )
    },
    {
      source: "gutendex",
      promise: getJson(
        `https://gutendex.com/books/?search=${encEnSecondary}`
      )
    },
    {
      source: "archive",
      promise: getJson(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${enPrimary}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=12&page=1&output=json`
      )
    },
    {
      source: "crossref",
      promise: getJson(
        `https://api.crossref.org/works?query.bibliographic=${encEnPrimary}&filter=type:book&rows=10`
      )
    }
  ];

  const responses = await Promise.allSettled(jobs.map(job => job.promise));
  const collected = [];
  let successfulRequests = 0;

  for (let i = 0; i < responses.length; i++) {
    const res = responses[i];
    if (res.status !== "fulfilled" || !res.value) continue;
    successfulRequests++;

    const src = jobs[i].source;

    if (src === "openlibrary" || src === "openlibrary_uz") {
      const forceUz = src === "openlibrary_uz";
      for (const item of res.value.docs || []) {
        const book = fromOpenLibrary(item, forceUz);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else if (src === "google" || src === "google_uz") {
      const forceUz = src === "google_uz";
      for (const item of res.value.items || []) {
        const book = fromGoogleBooks(item, forceUz);
        if (book.title && !blocked([book.title, book.author, ...book.subjects, book.description])) {
          collected.push(book);
        }
      }
    } else if (src === "archive" || src === "archive_uz") {
      const forceUz = src === "archive_uz";
      for (const doc of res.value.response?.docs || []) {
        const book = fromInternetArchive(doc, forceUz);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else if (src === "wikisource_uz") {
      for (const item of res.value.query?.search || []) {
        const book = fromUzWikisource(item);
        if (book.title && !blocked([book.title, book.description])) {
          collected.push(book);
        }
      }
    } else if (src === "gutendex") {
      for (const item of (res.value.results || []).slice(0, 10)) {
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

  // Dublikatlarni tozalash (o'zbekcha va bepul PDF nusxasini saqlab qolish)
  const byKey = new Map();

  for (const book of collected) {
    const key = (book.title + "|" + book.author).toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key) continue;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, book);
    } else if (
      (isUzbekBook(book) && !isUzbekBook(existing)) ||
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
    relevance(b, uzQuery, enPrimary) - relevance(a, uzQuery, enPrimary) ||
    Number(isUzbekBook(b)) - Number(isUzbekBook(a)) ||
    Number(b.downloadAllowed) - Number(a.downloadAllowed) ||
    Number(b.canReadOnline) - Number(a.canReadOnline) ||
    String(a.title).localeCompare(String(b.title))
  );

  return {
    books: unique.slice(0, 60),
    totalFound: unique.length,
    message: unique.length === 0
      ? "Bu so‘rov bo‘yicha kitob topilmadi. Boshqa kalit so‘z bilan urinib ko‘ring."
      : "",
    sources: [
      { name: "Internet Archive (O‘zbekcha + Xalqaro)", url: "https://archive.org/" },
      { name: "Open Library (O‘zbekcha + Xalqaro)", url: "https://openlibrary.org/" },
      { name: "Google Books", url: "https://books.google.com/" },
      { name: "O‘zbekcha Wikisource", url: "https://uz.wikisource.org/" },
      { name: "OpenAlex", url: "https://openalex.org/" },
      { name: "Project Gutenberg", url: "https://www.gutenberg.org/" },
      { name: "Crossref", url: "https://www.crossref.org/" }
    ],
    note: "Natijalar o‘zbekcha va xalqaro ochiq manbalardan yig‘ildi. O‘zbekcha hamda bepul PDF kitoblar yuqoriga chiqarildi."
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
