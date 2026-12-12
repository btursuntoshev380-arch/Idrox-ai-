// Qo'shimcha papka: api/library_exact/index.js
// Mavjud kodga tegmasdan, diniy/siyosiy cheklov va aniq qidiruv bilan ishlaydi

import {
  clean,
  getJson,
  newAlphabetToOldLatin,
  latinToCyrillicUz,
  isBlocked,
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

function expandMathSynonyms(coreLower) {
  if (/matematika|математика|algebra|алгебра|geometriya|геометрия|math/i.test(coreLower)) {
    return ["matematika", "математика", "algebra", "алгебра", "mathematics"];
  }
  return [];
}

function scoreBook(book, coreQuery, grade, synonyms = []) {
  const title = (book.title || "").toLowerCase();
  const author = (book.author || "").toLowerCase();
  const subjects = (book.subjects || []).join(" ").toLowerCase();
  const combined = `${title} ${author} ${subjects}`;

  const baseTokens = `${coreQuery} ${newAlphabetToOldLatin(coreQuery)} ${latinToCyrillicUz(coreQuery)}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(t => t.length >= 3);

  const allTokens = [...new Set([...baseTokens, ...synonyms.map(s => s.toLowerCase())])];

  let hits = 0;
  let score = 0;

  for (const tok of allTokens) {
    const isBase = baseTokens.includes(tok);
    if (title.includes(tok)) {
      score += isBase ? 35 : 18;
      hits++;
    } else if (author.includes(tok)) {
      score += isBase ? 25 : 10;
      hits++;
    } else if (subjects.includes(tok)) {
      score += isBase ? 12 : 6;
      hits++;
    }
  }

  if (hits === 0) return -100;

  if (grade) {
    const gRe = new RegExp(`(^|[^\\d])${grade}\\s*-?\\s*(sinf|синф|класс|grade)?([^\\d]|$)`, "i");
    if (gRe.test(combined)) score += 45;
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
      return json({
        success: true,
        folder: "api/library_exact",
        books: [],
        totalFound: 0,
        message: "Kamida 2 ta belgi kiriting."
      });
    }

    if (isBlocked([rawQ])) {
      return json({
        success: true,
        folder: "api/library_exact",
        query: rawQ,
        blocked: true,
        totalFound: 0,
        books: [],
        message: "Diniy va siyosiy mavzularga cheklov qo‘yilgan."
      });
    }

    const grade = extractGrade(rawQ);
    const core = cleanSubjectWords(rawQ);
    const uzOld = newAlphabetToOldLatin(core);
    const uzCyr = latinToCyrillicUz(core);
    const synonyms = expandMathSynonyms(core.toLowerCase());
    const targetPhrase = grade ? `${grade} sinf ${uzOld}` : uzOld;

    const searchTerms = [...new Set([
      targetPhrase,
      uzOld,
      uzCyr,
      ...(synonyms.length ? [grade ? `${grade} ${synonyms[1]}` : synonyms[1], synonyms[0]] : [])
    ])].filter(Boolean);

    const queries = [];
    for (const term of searchTerms.slice(0, 4)) {
      queries.push(
        getJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${term}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=20&page=1&output=json`)
          .then(d => (d.response?.docs || []).map(x => fromInternetArchive(x, true)))
          .catch(() => [])
      );
      queries.push(
        getJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(term)}&limit=15&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`)
          .then(d => (d.docs || []).map(x => fromOpenLibrary(x, true)))
          .catch(() => [])
      );
    }

    const groups = await Promise.all(queries);
    const merged = new Map();

    for (const list of groups) {
      for (const book of list) {
        if (!book.title) continue;
        if (isBlocked([book.title, book.author, ...(book.subjects || [])])) continue;

        const key = `${book.title.toLowerCase()}|${book.author.toLowerCase()}`;
        if (!merged.has(key)) {
          merged.set(key, book);
        }
      }
    }

    const ranked = Array.from(merged.values())
      .map(book => ({ book, score: scoreBook(book, core, grade, synonyms) }))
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
