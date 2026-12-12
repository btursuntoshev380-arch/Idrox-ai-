// Qo'shimcha papka: api/library_exact/index.js
// Mavjud kodga tegmasdan, alohida endpoint sifatida ishlaydi: /api/library_exact?q=...

import {
  clean,
  getJson,
  newAlphabetToOldLatin,
  latinToCyrillicUz,
  isUzbekBook,
  fromOpenLibrary,
  fromInternetArchive
} from "./sources.js";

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

function extractGrade(q) {
  const m = String(q || "").match(/\b(1[01]|[1-9])\s*-?\s*(?:sinf|синф|класс|grade)\b/i)
    || String(q || "").match(/\b(1[01]|[1-9])\b/);
  return m ? m[1] : "";
}

function cleanSubjectWords(q) {
  const stop = new Set([
    "sinf", "синф", "класс", "grade", "kitob", "kitobi", "darslik", "darsligi",
    "asar", "asari", "asarlari", "roman", "romani", "qollanma", "qo'llanma", "qo‘llanma"
  ]);
  const words = String(q || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w && !stop.has(w) && !/^(1[01]|[1-9])$/.test(w));
  return (words.length ? words.join(" ") : q).trim();
}

function scoreBook(book, coreQuery, grade) {
  const title = (book.title || "").toLowerCase();
  const author = (book.author || "").toLowerCase();
  const subjects = (book.subjects || []).join(" ").toLowerCase();
  const combined = `${title} ${author} ${subjects}`;

  const tokens = `${coreQuery} ${newAlphabetToOldLatin(coreQuery)} ${latinToCyrillicUz(coreQuery)}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(t => t.length >= 3);

  let hits = 0;
  let score = 0;

  for (const tok of [...new Set(tokens)]) {
    if (title.includes(tok)) {
      score += 35;
      hits++;
    } else if (author.includes(tok)) {
      score += 25;
      hits++;
    } else if (subjects.includes(tok)) {
      score += 10;
      hits++;
    }
  }

  if (hits === 0) return -100;

  if (grade) {
    const gRe = new RegExp(`(^|[^\\d])${grade}\\s*-?\\s*(sinf|синф|класс|grade)?([^\\d]|$)`, "i");
    if (gRe.test(combined)) score += 40;
  }

  if (isUzbekBook(book)) score += 50;
  if (book.downloadAllowed) score += 6;
  if (book.canReadOnline) score += 4;
  return score;
}

export default async function handler(req) {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  try {
    const params = req.method === "GET"
      ? Object.fromEntries(new URL(req.url).searchParams.entries())
      : (req.body && typeof req.body === "object" ? req.body : await req.json().catch(() => ({})));

    const rawQ = clean(params.q || params.query || "", 160);
    if (rawQ.length < 2) {
      return json({ success: true, books: [], totalFound: 0, message: "Kamida 2 ta belgi kiriting." });
    }

    const grade = extractGrade(rawQ);
    const core = cleanSubjectWords(rawQ);
    const uzOld = newAlphabetToOldLatin(core);
    const uzCyr = latinToCyrillicUz(core);
    const targetPhrase = grade ? `${grade} sinf ${uzOld}` : uzOld;

    const queries = [
      getJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${targetPhrase}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=20&page=1&output=json`)
        .then(d => (d.response?.docs || []).map(x => fromInternetArchive(x, true)))
        .catch(() => []),
      getJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${uzCyr}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=20&page=1&output=json`)
        .then(d => (d.response?.docs || []).map(x => fromInternetArchive(x, true)))
        .catch(() => []),
      getJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(targetPhrase)}&limit=20&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`)
        .then(d => (d.docs || []).map(x => fromOpenLibrary(x, true)))
        .catch(() => [])
    ];

    const groups = await Promise.all(queries);
    const merged = new Map();

    for (const list of groups) {
      for (const book of list) {
        if (!book.title) continue;
        const key = `${book.title.toLowerCase()}|${book.author.toLowerCase()}`;
        if (!merged.has(key)) merged.set(key, book);
      }
    }

    const ranked = Array.from(merged.values())
      .map(book => ({ book, score: scoreBook(book, core, grade) }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(item => item.book);

    return json({
      success: true,
      folder: "api/library_exact",
      query: rawQ,
      totalFound: ranked.length,
      books: ranked.slice(0, 50)
    });
  } catch (err) {
    return json({ success: false, error: err.message || "Xatolik yuz berdi." }, 500);
  }
}
