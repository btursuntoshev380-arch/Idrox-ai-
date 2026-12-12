
/*
 IDROX AI — LIBRARY API
 Vercel Node.js Serverless Function
 Manbalar: Open Library + Google Books + Internet Archive

 GET:
 /api/library?action=search&q=biology

 POST:
 { "action":"save", "userId":"user1", "days":7, "book":{...} }
 { "action":"list", "userId":"user1" }
 { "action":"delete", "userId":"user1", "bookId":"ol_123" }
*/

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

function send(res, status, data) {
  Object.entries(CORS).forEach(([key, value]) => {
    res.setHeader(key, value);
  });

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.status(status).json(data);
}

function clean(value, max = 180) {
  return typeof value === "string"
    ? value.trim().slice(0, max)
    : "";
}

function readBody(req) {
  let body = req.body;

  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return null;
    }
  }

  return body && typeof body === "object" ? body : {};
}

function hash(value) {
  let h = 2166136261;

  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }

  return (h >>> 0).toString(16);
}

// Kutubxona qidiruvidan chiqarilgan mavzular.
const blockedTerms = [
  "religion", "religious", "islam", "islamic",
  "muslim", "quran", "koran", "hadith",
  "bible", "christian", "christianity",
  "judaism", "jewish", "hindu", "hinduism",
  "buddhism", "buddhist", "tafsir", "fiqh",
  "theology", "prayer", "worship",
  "diniy", "dini", "islom", "islomiy",
  "qur'on", "quron", "hadis", "bibliya",
  "xristian", "yahudiy", "buddizm",
  "hinduizm", "dinshunoslik",

  "politics", "political", "politician",
  "government", "election", "parliament",
  "president", "party politics", "ideology",
  "communism", "socialism", "nationalism",
  "fascism", "democracy", "geopolitics",
  "siyosat", "siyosiy", "saylov",
  "parlament", "prezident", "hukumat",
  "mafkur", "kommunizm", "sotsializm",
  "fashizm", "terrorizm", "ekstremizm"
];

function blocked(parts) {
  const value = parts
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return blockedTerms.some(term => value.includes(term));
}

// Har bir tashqi API so'roviga vaqt chegarasi.
async function getJson(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "IDROX-AI-Library/1.2"
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// O'zbekcha fan nomlarini kengaytirish.
function makeSearchTerms(query) {
  const normalized = query.toLowerCase().trim();
  const terms = [query];

  const dictionary = [
    {
      keys: ["odam anatomiyasi", "inson anatomiyasi"],
      values: ["human anatomy", "anatomy textbook"]
    },
    {
      keys: ["anatomiya"],
      values: ["anatomy textbook"]
    },
    {
      keys: ["ingliz grammatikasi", "ingliz tili grammatikasi"],
      values: ["English grammar", "English grammar textbook"]
    },
    {
      keys: ["ingliz tili"],
      values: ["English language learning", "English textbook"]
    },
    {
      keys: ["biologiya"],
      values: ["biology textbook"]
    },
    {
      keys: ["kimyo"],
      values: ["chemistry textbook"]
    },
    {
      keys: ["fizika"],
      values: ["physics textbook"]
    },
    {
      keys: ["matematika"],
      values: ["mathematics textbook", "math textbook"]
    },
    {
      keys: ["tarix"],
      values: ["history textbook"]
    },
    {
      keys: ["geografiya"],
      values: ["geography textbook"]
    },
    {
      keys: ["informatika"],
      values: ["computer science textbook"]
    },
    {
      keys: ["dasturlash"],
      values: ["programming textbook"]
    },
    {
      keys: ["adabiyot"],
      values: ["literature textbook"]
    },
    {
      keys: ["iqtisodiyot"],
      values: ["economics textbook"]
    },
    {
      keys: ["fonetika"],
      values: ["phonetics textbook"]
    },
    {
      keys: ["tilshunoslik"],
      values: ["linguistics textbook"]
    }
  ];

  for (const item of dictionary) {
    if (item.keys.some(key => normalized.includes(key))) {
      terms.push(...item.values);
    }
  }

  return [...new Set(terms)].slice(0, 3);
}

// Open Library natijasi.
function fromOpenLibrary(item) {
  const title = clean(item.title, 240);
  const author = clean((item.author_name || []).join(", "));
  const subjects = (item.subject || [])
    .slice(0, 15)
    .map(x => clean(x, 100));

  const access = clean(item.ebook_access, 40);
  const key = clean(item.key, 120);

  return {
    id: "ol_" + hash(key || title + author),
    source: "Open Library",
    title,
    author,
    year: item.first_publish_year || null,
    subjects,
    language: (item.language || []).slice(0, 5),

    openUrl: key
      ? "https://openlibrary.org" + key
      : "",

    coverUrl: item.cover_i
      ? `https://covers.openlibrary.org/b/id/${item.cover_i}-M.jpg`
      : "",

    canReadOnline: Boolean(
      item.has_fulltext ||
      access === "public" ||
      access === "borrowable"
    ),

    downloadAllowed: access === "public",

    accessNote: access === "public"
      ? "Ochiq kirish belgisi mavjud."
      : access === "borrowable"
        ? "Manba ruxsat bergan tartibda qarzga olish mumkin."
        : "O'qish imkoniyatini manbaning o'zida tekshiring."
  };
}

// Google Books natijasi.
function fromGoogleBooks(item) {
  const info = item.volumeInfo || {};
  const access = item.accessInfo || {};
  const links = [];

  if (
    access.pdf?.isAvailable &&
    access.pdf.downloadLink
  ) {
    links.push({
      format: "PDF",
      url: access.pdf.downloadLink
    });
  }

  if (
    access.epub?.isAvailable &&
    access.epub.downloadLink
  ) {
    links.push({
      format: "EPUB",
      url: access.epub.downloadLink
    });
  }

  const id = clean(item.id, 100);

  return {
    id: "gb_" + id,
    source: "Google Books",
    title: clean(info.title, 240),
    author: clean((info.authors || []).join(", ")),
    year: clean(info.publishedDate, 20),

    subjects: (info.categories || [])
      .slice(0, 15)
      .map(x => clean(x, 100)),

    description: clean(info.description, 700),

    language: [clean(info.language, 10)].filter(Boolean),

    openUrl: clean(info.previewLink, 500) ||
      `https://books.google.com/books?id=${encodeURIComponent(id)}`,

    coverUrl: clean(info.imageLinks?.thumbnail, 500)
      .replace(/^http:/, "https:"),

    canReadOnline:
      access.viewability === "ALL_PAGES" ||
      access.viewability === "PARTIAL",

    downloadAllowed: links.length > 0,
    downloadLinks: links,

    accessNote: links.length
      ? "PDF yoki EPUB havolasi mavjud."
      : "O'qish imkoniyatini Google Books sahifasida tekshiring."
  };
}

// Internet Archive natijasi.
function fromInternetArchive(item) {
  const identifier = clean(item.identifier, 180);

  const creator = Array.isArray(item.creator)
    ? item.creator.map(x => clean(x, 100)).join(", ")
    : clean(item.creator, 180);

  return {
    id: "ia_" + identifier,
    source: "Internet Archive",
    title: clean(item.title, 240),
    author: creator,
    year: clean(item.date, 20),

    subjects: Array.isArray(item.subject)
      ? item.subject.slice(0, 12).map(x => clean(x, 100))
      : [clean(item.subject, 100)].filter(Boolean),

    language: [clean(item.language, 30)].filter(Boolean),

    description: clean(item.description, 700),

    openUrl: identifier
      ? `https://archive.org/details/${encodeURIComponent(identifier)}`
      : "",

    coverUrl: identifier
      ? `https://archive.org/services/img/${encodeURIComponent(identifier)}`
      : "",

    // Katalog natijasi o'qish yoki yuklash huquqini kafolatlamaydi.
    canReadOnline: false,
    downloadAllowed: false,

    accessNote:
      "O'qish va yuklab olish imkoniyatini Internet Archive sahifasida tekshiring."
  };
}

// Natijalarni saralash.
function relevance(book, query) {
  const q = query.toLowerCase();
  const title = (book.title || "").toLowerCase();
  const author = (book.author || "").toLowerCase();
  const subjects = (book.subjects || []).join(" ").toLowerCase();
  const description = (book.description || "").toLowerCase();

  const tokens = [
    ...new Set(
      q.split(/[^\p{L}\p{N}]+/u)
        .filter(x => x.length > 1)
    )
  ];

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

// Uchta manbadan kitob qidirish.
async function searchBooks(queryValue) {
  const query = clean(queryValue, 160);

  if (query.length < 2) {
    return {
      books: [],
      totalFound: 0,
      message: "Kamida 2 ta belgi kiriting."
    };
  }

  if (blocked([query])) {
    return {
      books: [],
      totalFound: 0,
      blocked: true,
      message: "Bu mavzu kutubxona qoidalariga ko'ra qidiruvdan chiqarilgan."
    };
  }

  const terms = makeSearchTerms(query);
  const jobs = [];

  for (const term of terms) {
    const encoded = encodeURIComponent(term);

    // Open Library
    jobs.push({
      source: "openlibrary",
      promise: getJson(
        "https://openlibrary.org/search.json" +
        `?q=${encoded}&limit=25` +
        "&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext"
      )
    });

    // Google Books
    jobs.push({
      source: "google",
      promise: getJson(
        "https://www.googleapis.com/books/v1/volumes" +
        `?q=${encoded}&maxResults=25&printType=books`
      )
    });

    // Internet Archive
    const params = new URLSearchParams();

    params.set("q", `(${term}) AND mediatype:texts`);

    [
      "identifier",
      "title",
      "creator",
      "date",
      "description",
      "language",
      "subject"
    ].forEach(field => params.append("fl[]", field));

    params.set("rows", "25");
    params.set("page", "1");
    params.set("output", "json");

    jobs.push({
      source: "archive",
      promise: getJson(
        "https://archive.org/advancedsearch.php?" +
        params.toString()
      )
    });
  }

  // Barcha so'rovlarni kutamiz, bittasi ishlamasa boshqalari davom etadi.
  const responses = await Promise.allSettled(
    jobs.map(job => job.promise)
  );

  const collected = [];
  let successfulRequests = 0;

  for (let i = 0; i < responses.length; i++) {
    const result = responses[i];

    if (result.status !== "fulfilled") continue;

    successfulRequests++;

    const data = result.value;

    if (jobs[i].source === "openlibrary") {
      for (const item of data.docs || []) {
        const book = fromOpenLibrary(item);

        if (
          book.title &&
          !blocked([book.title, book.author, ...book.subjects])
        ) {
          collected.push(book);
        }
      }
    }

    if (jobs[i].source === "google") {
      for (const item of data.items || []) {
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
          collected.push(book);
        }
      }
    }

    if (jobs[i].source === "archive") {
      const docs = data.response?.docs || [];

      for (const item of docs) {
        const book = fromInternetArchive(item);

        if (
          book.title &&
          book.openUrl &&
          !blocked([
            book.title,
            book.author,
            ...book.subjects,
            book.description
          ])
        ) {
          collected.push(book);
        }
      }
    }
  }

  if (successfulRequests === 0) {
    const error = new Error(
      "Kitob manbalariga ulanib bo'lmadi. Keyinroq qayta urinib ko'ring."
    );

    error.status = 502;
    throw error;
  }

  // Takroriy kitoblarni olib tashlash.
  const unique = [];
  const seen = new Set();

  for (const book of collected) {
    const key = (
      book.title + "|" + book.author
    ).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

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

    sources: [
      {
        name: "Open Library",
        url: "https://openlibrary.org/"
      },
      {
        name: "Google Books",
        url: "https://books.google.com/"
      },
      {
        name: "Internet Archive",
        url: "https://archive.org/"
      }
    ],

    note: "O'qish va yuklab olish huquqini kitobning asl manbasida tekshiring."
  };
}

// Upstash Redis.
async function redis(command, ...args) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    const error = new Error(
      "Saqlash bazasi ulanmagan. Upstash Redis sozlamalarini tekshiring."
    );

    error.status = 503;
    throw error;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, {
      method: "POST",

      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },

      body: JSON.stringify([command, ...args]),
      signal: controller.signal
    });

    const data = await response.json();

    if (!response.ok || data.error) {
      throw new Error(data.error || "Redis xatosi.");
    }

    return data.result;
  } finally {
    clearTimeout(timer);
  }
}

const userKey = id => "idrox:library:" + hash(id);

// Asosiy Vercel API handler.
export default async function handler(req, res) {
  Object.entries(CORS).forEach(([key, value]) => {
    res.setHeader(key, value);
  });

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  try {
    let body;

    if (req.method === "GET") {
      const parsed = new URL(
        req.url,
        "https://idrox-ai-ashen.vercel.app"
      );

      body = {
        action: parsed.searchParams.get("action") || "search",
        q: parsed.searchParams.get("q") ||
           parsed.searchParams.get("query") || ""
      };
    } else if (req.method === "POST") {
      body = readBody(req);

      if (body === null) {
        return send(res, 400, {
          error: "So'rov JSON formatida emas."
        });
      }
    } else {
      res.setHeader("Allow", "GET, POST, OPTIONS");

      return send(res, 405, {
        error: "GET yoki POST so'rovi kerak."
      });
    }

    const action = clean(
      body.action || "search",
      30
    ).toLowerCase();

    // QIDIRISH
    if (action === "search") {
      const result = await searchBooks(
        body.q || body.query || ""
      );

      return send(res, 200, {
        success: true,
        ...result
      });
    }

    // Quyidagi amallar POST orqali bajariladi.
    if (req.method !== "POST") {
      return send(res, 405, {
        error: "Bu amal uchun POST kerak."
      });
    }

    // KITOBNI SAQLASH
    if (action === "save") {
      const userId = clean(body.userId, 120);
      const book = body.book;

      const days = Math.max(
        1,
        Math.min(30, Number(body.days) || 7)
      );

      if (
        !userId ||
        !book ||
        !clean(book.id, 180) ||
        !clean(book.title, 240)
      ) {
        return send(res, 400, {
          error: "userId va kitob ma'lumoti kerak."
        });
      }

      if (
        blocked([
          book.title,
          book.author,
          ...(Array.isArray(book.subjects) ? book.subjects : [])
        ])
      ) {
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
        `${userKey(userId)}:${clean(book.id, 180)}`,
        JSON.stringify(entry),
        "EX",
        days * 86400
      );

      return send(res, 200, {
        saved: true,
        book: entry
      });
    }

    // SAQLANGAN KITOBLAR RO'YXATI
    if (action === "list") {
      const userId = clean(body.userId, 120);

      if (!userId) {
        return send(res, 400, {
          error: "userId kerak."
        });
      }

      const keys = await redis(
        "KEYS",
        `${userKey(userId)}:*`
      );

      if (!Array.isArray(keys) || !keys.length) {
        return send(res, 200, {
          books: []
        });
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

      return send(res, 200, {
        books
      });
    }

    // KITOBNI O'CHIRISH
    if (action === "delete") {
      const userId = clean(body.userId, 120);
      const bookId = clean(body.bookId, 180);

      if (!userId || !bookId) {
        return send(res, 400, {
          error: "userId va bookId kerak."
        });
      }

      await redis(
        "DEL",
        `${userKey(userId)}:${bookId}`
      );

      return send(res, 200, {
        deleted: true
      });
    }

    return send(res, 400, {
      error: "Noma'lum amal. search, save, list yoki delete ishlating."
    });

  } catch (error) {
    console.error("IDROX LIBRARY ERROR:", error);

    if (error?.name === "AbortError") {
      return send(res, 504, {
        error: "So'rov vaqti tugadi. Qayta urinib ko'ring."
      });
    }

    return send(res, error.status || 500, {
      error: error.message || "Kutubxona serverida xatolik."
    });
  }
                 }
    
