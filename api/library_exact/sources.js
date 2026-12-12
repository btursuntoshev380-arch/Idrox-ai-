// Qo'shimcha papka: api/library_exact/sources.js
// Manbalardan ma'lumot olish, tilni to'g'ri aniqlash, cheklov filtri va formatlash

export const clean = (value, max = 180) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

export function hash(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export async function getJson(url, timeoutMs = 7000) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "IDROX-AI-Library-Exact/1.2 (mailto:support@idrox.ai)",
      "Accept": "application/json"
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    throw new Error("Manba javob bermadi: " + response.status);
  }
  return response.json();
}

export function newAlphabetToOldLatin(text) {
  return (text || "")
    .replace(/Ö/g, "O‘")
    .replace(/ö/g, "o‘")
    .replace(/Ğ/g, "G‘")
    .replace(/ğ/g, "g‘")
    .replace(/Ş/g, "Sh")
    .replace(/ş/g, "sh")
    .replace(/Ç/g, "Ch")
    .replace(/ç/g, "ch")
    .replace(/[ŮŪŬ]/g, "U")
    .replace(/[ůūŭ]/g, "u");
}

export function latinToCyrillicUz(text) {
  let s = newAlphabetToOldLatin(text);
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

export function isBlocked(parts) {
  const joined = (parts || []).filter(Boolean).join(" ");
  const variants = [
    joined.toLowerCase(),
    newAlphabetToOldLatin(joined).toLowerCase(),
    latinToCyrillicUz(joined).toLowerCase()
  ];
  return variants.some(v => blockedTerms.some(term => v.includes(term)));
}

export function hasUzbekCyrillic(str) {
  return /[ўЎғҒқҚҳҲ]/.test(str || "");
}

export function isUzbekBook(book) {
  const langs = (book.language || []).map(x => String(x).toLowerCase());
  if (langs.some(l => l === "uz" || l === "uzb" || l.includes("uzbek") || l.includes("o'zbek") || l.includes("o‘zbek"))) {
    return true;
  }

  const text = `${book.title || ""} ${book.author || ""} ${(book.subjects || []).join(" ")}`;
  if (hasUzbekCyrillic(text)) {
    return true;
  }

  return /\b(sinf|darslik|qo['‘’`]llanma|kitob|roman|qissa|hikoya|she['‘’`]r|matematika|algebra|geometriya|anatomiya|tarix|adabiyot|o['‘’`]zbekiston|toshkent|samarqand|buxoro|navoiy|bobur|qodiriy|cho['‘’`]lpon|oybek|hoshimov)\b/i.test(text);
}

export function fromOpenLibrary(item) {
  const title = newAlphabetToOldLatin(clean(item.title, 240));
  const author = newAlphabetToOldLatin(clean((item.author_name || []).join(", ")));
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
    coverUrl: item.cover_i ? `https://covers.openlibrary.org/b/id/${item.cover_i}-M.jpg` : "",
    canReadOnline: canRead,
    downloadAllowed: access === "public",
    downloadLinks: [],
    accessNote: access === "public"
      ? "Ochiq matn / Internet Archive havolasi mavjud."
      : access === "borrowable"
        ? "Open Library da onlayn o‘qish imkoni mavjud."
        : "Manba sahifasidagi nashr va o‘qish holatini tekshiring."
  };
}

export function fromInternetArchive(doc) {
  const identifier = clean(doc.identifier, 140);
  const rawTitle = clean(Array.isArray(doc.title) ? doc.title[0] : doc.title, 240);
  const creator = Array.isArray(doc.creator) ? doc.creator.join(", ") : doc.creator;
  const subjects = Array.isArray(doc.subject)
    ? doc.subject.slice(0, 10).map(x => clean(x, 100))
    : (doc.subject ? [clean(doc.subject, 100)] : []);

  return {
    id: "ia_" + hash(identifier || rawTitle),
    source: "Internet Archive",
    title: newAlphabetToOldLatin(rawTitle),
    author: newAlphabetToOldLatin(clean(creator, 180)),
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
    accessNote: "Internet Archive da onlayn o‘qish va ochiq fayllarni ko‘rish mumkin."
  };
}
