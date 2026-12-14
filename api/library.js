
// IDROX AI — Kutubxona API
// GET /api/library?action=search&q=biology
// POST {action:"save",userId:"...",days:7,book:{...}}
// POST {action:"list",userId:"..."}
// POST {action:"delete",userId:"...",bookId:"..."}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400"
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
  "religion", "religious", "islam", "islamic", "muslim",
  "quran", "koran", "hadith", "bible", "christian",
  "christianity", "judaism", "jewish", "hindu", "hinduism",
  "buddhism", "buddhist", "tafsir", "fiqh", "theology",
  "prayer", "worship", "diniy", "dini", "islom", "islomiy",
  "qur'on", "quron", "hadis", "bibliya", "xristian",
  "yahudiy", "buddizm", "hinduizm", "dinshunoslik",
  "politics", "political", "politician", "government",
  "election", "parliament", "president", "party politics",
  "ideology", "communism", "socialism", "nationalism",
  "fascism", "democracy", "geopolitics", "siyosat",
  "siyosiy", "saylov", "parlament", "prezident",
  "hukumat", "mafkur", "kommunizm", "sotsializm",
  "fashizm", "terrorism", "terrorist propaganda",
  "violent extremism", "extremist propaganda",
  "terrorizm", "ekstremizm"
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

// O‘zbekiston kitob manbalari.
// Hozircha rasmiy saytlariga havola beradi.
const UZBEK_BOOK_SOURCES = [
  {
    name: "ZiyoNET",
    url: "https://ziyonet.uz/"
  },
  {
    name: "Kitobxon",
    url: "https://kitobxon.com/"
  },
  {
    name: "Asaxiy",
    url: "https://asaxiy.uz/"
  },
  {
    name: "O‘zbekiston Milliy kutubxonasi",
    url: "https://natlib.uz/"
  }
];

// Kitob qidirish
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

  const books = UZBEK_BOOK_SOURCES.map(source => ({
    id: "uz_" + hash(source.name + "|" + q),
    source: source.name,
    title: source.name + " — “" + q + "” bo‘yicha qidirish",
    author: "",
    year: null,
    subjects: [],
    description: "Rasmiy saytga o‘tib, qidiruv maydoniga kitob nomini kiriting.",
    language: ["uz"],
    openUrl: source.url,
    coverUrl: "",
    canReadOnline: false,
    downloadAllowed: false,
    downloadLinks: [],
    accessNote: "Kitob mavjudligi va yuklab olish imkoniyatini saytning o‘zida tekshiring."
  }));

  return {
    books,
    sources: UZBEK_BOOK_SOURCES,
    note: "Natijalar rasmiy sayt havolalaridir. Bu saytlarning katalogidan avtomatik kitob natijalari olinmaydi."
  };
}

// Upstash Redis bilan ishlash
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

// Asosiy API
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

    const action = clean(
      body.action || "search",
      30
    ).toLowerCase();

    // QIDIRISH
    if (action === "search") {
      const result = await searchBooks(
        body.q || body.query || ""
      );

      return send(res, 200, result);
    }

    if (req.method !== "POST") {
      return send(res, 405, {
        error: "Bu amal uchun POST kerak."
      });
    }

    // KITOBNI SAQLASH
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

    // SAQLANGAN KITOBLAR RO‘YXATI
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

    // KITOBNI O‘CHIRISH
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

      return send(res, 200, {
        deleted: true
      });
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
                              
