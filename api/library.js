// IDROX AI — Kuchli Kutubxona API (Vercel Edge Function)
// GET  /api/library?action=search&q=o'tkan+kunlar
// POST { action:"search", q:"o'tkan kunlar" }
// POST { action:"save", userId:"...", days:7, book:{...} }
// POST { action:"list", userId:"..." }
// POST { action:"delete", userId:"...", bookId:"..." }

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

function normalizeQuery(raw) {
  return clean(raw, 160)
    .replace(/([a-zA-Z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-zA-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

// Yangi alifbo (Ö ö, Ğ ğ, Ş ş, Ç ç) -> Eski lotin (O', G', Sh, Ch)
function newAlphabetToOldLatin(text) {
  return (text || "")
    .replace(/Ö/g, "O‘")
    .replace(/ö/g, "o‘")
    .replace(/Ğ/g, "G‘")
    .replace(/ğ/g, "g‘")
    .replace(/Ş/g, "Sh")
    .replace(/ş/g, "sh")
    .replace(/Ç/g, "Ch")
    .replace(/ç/g, "ch");
}

// Eski lotin (O', G', Sh, Ch) -> Yangi alifbo (Ö ö, Ğ ğ, Ş ş, Ç ç)
function oldLatinToNewAlphabet(text) {
  return (text || "")
    .replace(/O['‘’`ʻ]/g, "Ö")
    .replace(/o['‘’`ʻ]/g, "ö")
    .replace(/G['‘’`ʻ]/g, "Ğ")
    .replace(/g['‘’`ʻ]/g, "ğ")
    .replace(/Sh/g, "Ş")
    .replace(/SH/g, "Ş")
    .replace(/sh/g, "ş")
    .replace(/Ch/g, "Ç")
    .replace(/CH/g, "Ç")
    .replace(/ch/g, "ç");
}

// Lotin (yangi va eski) -> Kirill o'zbek alifbosi
function latinToCyrillicUz(text) {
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

// Levenshtein masofasi — bitta-ikkita harf ortib ketsa, tushib qolsa yoki almashib qolsa aniqlaydi
function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 2) return 99;

  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const temp = dp[i];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[a.length];
}

// Fonetik/imlo normallashtirish: ketma-ket takrorlangan harflarni ("romann" -> "roman") va tutuq belgilarini tekislaydi
function squashTypos(text) {
  return newAlphabetToOldLatin(text || "")
    .toLowerCase()
    .replace(/['‘’`ʻ]/g, "")
    .replace(/(.)\1+/g, "$1")
    .replace(/x/g, "h")
    .trim();
}

// So'z yoki ibora ichida taxminiy (fuzzy) moslik bor-yo'qligini tekshiradi
function fuzzyIncludes(haystack, needle) {
  if (!haystack || !needle) return false;
  if (haystack.includes(needle)) return true;

  const hSquash = squashTypos(haystack);
  const nSquash = squashTypos(needle);
  if (nSquash.length >= 3 && hSquash.includes(nSquash)) return true;

  const hWords = hSquash.split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3);
  const nWords = nSquash.split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3);
  if (!nWords.length) return false;

  let matched = 0;
  for (const nw of nWords) {
    const maxDist = nw.length >= 6 ? 2 : 1;
    if (hWords.some(hw => hw.includes(nw) || nw.includes(hw) || editDistance(hw, nw) <= maxDist)) {
      matched++;
    }
  }
  return matched >= Math.ceil(nWords.length * 0.6);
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

async function getJson(url, timeoutMs = 7000) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "IDROX-AI-Library/8.0 (mailto:support@idrox.ai)",
      "Accept": "application/json"
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    throw new Error("Manba javob bermadi: " + response.status);
  }
  return response.json();
}

function hasCyrillic(str) {
  return /[а-яА-ЯёЁўЎғҒқҚҳҲ]/.test(str || "");
}

function isUzbekBook(book) {
  const langs = (book.language || []).map(x => String(x).toLowerCase());
  if (langs.some(l => l === "uz" || l === "uzb" || l.includes("uzbek") || l.includes("o'zbek") || l.includes("o‘zbek") || l.includes("ö"))) {
    return true;
  }
  const text = `${book.title || ""} ${book.author || ""} ${book.description || ""} ${(book.subjects || []).join(" ")}`;
  if (hasCyrillic(text) && !/[иыэюяё].*(россий|москв|русс|учебник)/i.test(text.toLowerCase())) {
    return true;
  }
  return /(o['‘’`]zbek|ö['‘’`ʻ]?zbek|roman|qissa|hikoya|she['‘’`]r|darslik|qo['‘’`]llanma|kitob|qodiriy|cho['‘’`]lpon|oybek|navoiy|bobur|utkir|o['‘’`]tkir|hoshimov|toshkent|ўзбек|роман|қисса|ҳикоя|дарслик|қўлланма|қодирий|чўлпон|ойбек|навоий|бобур|ҳошимов|тошкент)/i.test(text);
}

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

function fromUzWikipediaOrSource(item, domain = "uz.wikisource.org", label = "O‘zbekcha Wikisource") {
  const title = clean(item.title, 240);
  const snippet = clean(String(item.snippet || "").replace(/<[^>]*>/g, " "), 300);
  const url = `https://${domain}/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

  return {
    id: "uw_" + hash(domain + title),
    source: label,
    title,
    author: "O‘zbek ochiq kutubxonasi",
    year: null,
    subjects: ["O‘zbek adabiyoti va asarlar"],
    description: snippet,
    language: ["uz"],
    openUrl: url,
    coverUrl: "",
    canReadOnline: true,
    downloadAllowed: true,
    downloadLinks: [],
    accessNote: "O‘zbek tilidagi bepul va ochiq asar matni."
  };
}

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
    source: "Project Gutenberg (Badiiy)",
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
    accessNote: "Project Gutenberg — to‘liq bepul jahon adabiyoti va klassik romanlar."
  };
}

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

function resolveSearchTerms(query) {
  const normalized = query.toLowerCase().replace(/\s+/g, " ").trim();
  const normalizedOld = newAlphabetToOldLatin(normalized).toLowerCase();

  const dictionary = [
    // Badiiy adabiyot va janrlar
    { keys: ["badiiy", "badiiy kitob", "badiiy roman", "roman", "romanlar", "qissa", "hikoya", "hikoyalar"], uzCanonical: "roman qissa adabiyot", enPrimary: "classic fiction novel", enSecondary: "fiction" },
    { keys: ["detektiv", "izquvar", "jinoyat"], uzCanonical: "detektiv roman", enPrimary: "detective mystery novel", enSecondary: "detective fiction" },
    { keys: ["fantastika", "ilmiy fantastika", "fentezi"], uzCanonical: "fantastika roman", enPrimary: "science fiction fantasy novel", enSecondary: "science fiction" },
    { keys: ["sarguzasht"], uzCanonical: "sarguzasht roman", enPrimary: "adventure novel", enSecondary: "adventure" },
    { keys: ["dramatik", "drama", "tragediya"], uzCanonical: "drama pyesa", enPrimary: "classic drama play", enSecondary: "drama" },
    { keys: ["she'r", "she’r", "sheriyat", "poeziya", "g'azal", "g‘azal"], uzCanonical: "she'rlar g'azallar", enPrimary: "poetry anthology", enSecondary: "poetry" },
    { keys: ["ertak", "ertaklar", "bolalar adabiyoti"], uzCanonical: "o'zbek xalq ertaklari", enPrimary: "fairy tales children stories", enSecondary: "fairy tales" },

    // Mashhur o'zbek va jahon asarlari / yozuvchilari (imlo xatolari bilan ham aniqlanadi!)
    { keys: ["o'tkan kunlar", "o'tgan kunlar", "otkan kunlar", "otgan kunlar", "abdulla qodiriy", "qodiriy", "kodiriy"], uzCanonical: "O'tkan kunlar Abdulla Qodiriy", enPrimary: "Bygone Days Abdulla Qodiriy", enSecondary: "Qodiriy" },
    { keys: ["mehrobdan chayon", "mexrobdan chayon"], uzCanonical: "Mehrobdan chayon Abdulla Qodiriy", enPrimary: "Mehrobdan chayon Qodiriy", enSecondary: "Qodiriy" },
    { keys: ["kecha va kunduz", "cho'lpon", "cholpon"], uzCanonical: "Kecha va kunduz Cho'lpon", enPrimary: "Night and Day Cholpan", enSecondary: "Cholpan" },
    { keys: ["navoiy", "alisher navoiy", "xamsa", "hamsa"], uzCanonical: "Alisher Navoiy Xamsa", enPrimary: "Alisher Navoi", enSecondary: "Navoi" },
    { keys: ["bobur", "boburnoma", "zahiriddin muhammad bobur"], uzCanonical: "Boburnoma Zahiriddin Muhammad Bobur", enPrimary: "Baburnama Babur", enSecondary: "Baburnama" },
    { keys: ["o'tkir hoshimov", "otkir hoshimov", "dunyoning ishlari", "ikki eshik orasi"], uzCanonical: "O'tkir Hoshimov Dunyoning ishlari", enPrimary: "Utkir Hoshimov", enSecondary: "Hoshimov" },
    { keys: ["chingiz aytmatov", "aytmatov", "jamila", "oq kema", "asrga tatigulik kun"], uzCanonical: "Chingiz Aytmatov", enPrimary: "Chingiz Aitmatov", enSecondary: "Aitmatov" },
    { keys: ["lev tolstoy", "tolstoy", "urush va tinchlik", "anna karenina"], uzCanonical: "Lev Tolstoy Urush va tinchlik", enPrimary: "Leo Tolstoy War and Peace", enSecondary: "Tolstoy" },
    { keys: ["dostoyevskiy", "dostoevskiy", "jinoyat va jazo"], uzCanonical: "Fyodor Dostoyevskiy Jinoyat va jazo", enPrimary: "Fyodor Dostoevsky Crime and Punishment", enSecondary: "Dostoevsky" },
    { keys: ["shekspir", "hamlet", "gamlet", "romeo va julyetta"], uzCanonical: "Uilyam Shekspir Hamlet", enPrimary: "William Shakespeare", enSecondary: "Shakespeare" },
    { keys: ["jyul vern", "jul vern", "kapitan grant bolalari", "sirli orol"], uzCanonical: "Jyul Vern", enPrimary: "Jules Verne", enSecondary: "Jules Verne" },
    { keys: ["artur konan doyl", "sherlok xolms", "sherlok holms"], uzCanonical: "Sherlok Xolms", enPrimary: "Sherlock Holmes Arthur Conan Doyle", enSecondary: "Sherlock Holmes" },
    { keys: ["agatha christie", "agata kristi"], uzCanonical: "Agata Kristi", enPrimary: "Agatha Christie", enSecondary: "Agatha Christie" },
    { keys: ["garri potter", "harry potter", "gari poter"], uzCanonical: "Garri Potter", enPrimary: "Harry Potter", enSecondary: "fantasy" },

    // O'quv va ilmiy mavzular
    { keys: ["destination b2", "destinashn b2"], uzCanonical: "Destination B2", enPrimary: "Destination B2 grammar vocabulary", enSecondary: "Destination B2" },
    { keys: ["destination c1", "destination c2"], uzCanonical: "Destination C1 C2", enPrimary: "Destination C1 C2 grammar vocabulary", enSecondary: "Destination C1" },
    { keys: ["destination b1"], uzCanonical: "Destination B1", enPrimary: "Destination B1 grammar vocabulary", enSecondary: "Destination B1" },
    { keys: ["murphy", "merfi", "grammar in use"], uzCanonical: "English Grammar in Use Murphy", enPrimary: "English Grammar in Use Raymond Murphy", enSecondary: "Essential Grammar in Use" },
    { keys: ["ielts", "ayelts"], uzCanonical: "IELTS", enPrimary: "IELTS academic preparation", enSecondary: "IELTS practice" },
    { keys: ["odam anatomiyasi", "inson anatomiyasi", "anatomiya"], uzCanonical: "Odam anatomiyasi", enPrimary: "human anatomy", enSecondary: "anatomy textbook" },
    { keys: ["ingliz grammatikasi", "ingliz tili grammatikasi"], uzCanonical: "Ingliz tili grammatikasi", enPrimary: "English grammar", enSecondary: "English grammar textbook" },
    { keys: ["ingliz tili"], uzCanonical: "Ingliz tili darslik", enPrimary: "English language learning", enSecondary: "English textbook" },
    { keys: ["biologiya"], uzCanonical: "Biologiya darslik", enPrimary: "biology textbook", enSecondary: "biology" },
    { keys: ["kimyo"], uzCanonical: "Kimyo darslik", enPrimary: "chemistry textbook", enSecondary: "chemistry" },
    { keys: ["fizika"], uzCanonical: "Fizika darslik", enPrimary: "physics textbook", enSecondary: "physics" },
    { keys: ["matematika"], uzCanonical: "Matematika darslik", enPrimary: "mathematics textbook", enSecondary: "calculus algebra" },
    { keys: ["tarix", "o'zbekiston tarixi"], uzCanonical: "O'zbekiston tarixi", enPrimary: "world history textbook", enSecondary: "history of Uzbekistan" },
    { keys: ["geografiya"], uzCanonical: "Geografiya darslik", enPrimary: "geography textbook", enSecondary: "geography" },
    { keys: ["informatika"], uzCanonical: "Informatika darslik", enPrimary: "computer science textbook", enSecondary: "computer science" },
    { keys: ["dasturlash"], uzCanonical: "Dasturlash", enPrimary: "programming textbook", enSecondary: "python javascript" },
    { keys: ["adabiyot", "o'zbek adabiyoti"], uzCanonical: "O'zbek adabiyoti", enPrimary: "world literature novel", enSecondary: "literature" },
    { keys: ["iqtisodiyot"], uzCanonical: "Iqtisodiyot", enPrimary: "economics textbook", enSecondary: "economics" },
    { keys: ["psixologiya"], uzCanonical: "Psixologiya", enPrimary: "psychology textbook", enSecondary: "psychology" },
    { keys: ["tibbiyot"], uzCanonical: "Tibbiyot", enPrimary: "medical textbook", enSecondary: "clinical medicine" }
  ];

  // 1) To'g'ridan-to'g'ri yoki 2) xato yozilgan (fuzzy) lug'at mosligini topish
  let matchedEntry = dictionary.find(entry =>
    entry.keys.some(key => normalized.includes(key) || normalizedOld.includes(key))
  );

  if (!matchedEntry) {
    matchedEntry = dictionary.find(entry =>
      entry.keys.some(key => fuzzyIncludes(normalizedOld, key) || fuzzyIncludes(key, normalizedOld))
    );
  }

  // Agar xato yozilgan so'z lug'atda topilsa, to'g'rilangan shakli bilan qidiramiz!
  const effectiveUzQuery = matchedEntry ? matchedEntry.uzCanonical : query;
  const oldLat = newAlphabetToOldLatin(effectiveUzQuery);
  const newLat = oldLatinToNewAlphabet(effectiveUzQuery);
  const cyr = latinToCyrillicUz(effectiveUzQuery);

  if (matchedEntry) {
    return {
      uzOldLat: oldLat,
      uzNewLat: newLat,
      uzCyrillic: cyr,
      enPrimary: matchedEntry.enPrimary,
      enSecondary: matchedEntry.enSecondary,
      correctedQuery: effectiveUzQuery !== query ? effectiveUzQuery : ""
    };
  }

  // Lug'atda yo'q so'zlarda ham ortiqcha qo'shaloq harflarni tozalab qo'shimcha variant yasaymiz ("anatomiyya" -> "anatomiya")
  const cleanedTypoQuery = query.replace(/([a-zA-Zа-яА-ЯўЎғҒқҚҳҲöÖğĞşŞçÇ])\1+/g, "$1");

  return {
    uzOldLat: newAlphabetToOldLatin(cleanedTypoQuery),
    uzNewLat: oldLatinToNewAlphabet(cleanedTypoQuery),
    uzCyrillic: latinToCyrillicUz(cleanedTypoQuery),
    enPrimary: newAlphabetToOldLatin(cleanedTypoQuery),
    enSecondary: newAlphabetToOldLatin(cleanedTypoQuery),
    correctedQuery: cleanedTypoQuery !== query ? cleanedTypoQuery : ""
  };
}

// Aloqadorlik ballini hisoblaydi (aniq + xato harflarga chidamli fuzzy tekshiruv bilan)
function relevance(book, uzQuery, enPrimary, isDictionaryMatch) {
  const stopWords = new Set(["romani", "roman", "kitob", "kitobi", "darslik", "qollanma", "ozbek", "uzbek"]);
  const rawTokens = `${uzQuery} ${newAlphabetToOldLatin(uzQuery)} ${latinToCyrillicUz(uzQuery)} ${enPrimary}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(x => x.length > 2 && !stopWords.has(squashTypos(x)));

  const title = (book.title || "").toLowerCase();
  const author = (book.author || "").toLowerCase();
  const subjects = (book.subjects || []).join(" ").toLowerCase();
  const description = (book.description || "").toLowerCase();

  const titleWords = squashTypos(title).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3);
  const authorWords = squashTypos(author).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3);
  const subjectWords = squashTypos(subjects).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3);

  let matchedTokens = 0;
  let score = 0;

  for (const token of [...new Set(rawTokens)]) {
    const tSquash = squashTypos(token);
    const maxDist = tSquash.length >= 6 ? 2 : 1;

    if (title.includes(token) || (tSquash.length >= 3 && titleWords.some(w => w.includes(tSquash) || editDistance(w, tSquash) <= maxDist))) {
      score += 18;
      matchedTokens++;
    } else if (author.includes(token) || (tSquash.length >= 3 && authorWords.some(w => w.includes(tSquash) || editDistance(w, tSquash) <= maxDist))) {
      score += 12;
      matchedTokens++;
    } else if (subjects.includes(token) || (tSquash.length >= 3 && subjectWords.some(w => w.includes(tSquash) || editDistance(w, tSquash) <= maxDist))) {
      score += 7;
      matchedTokens++;
    } else if (description.includes(token)) {
      score += 4;
      matchedTokens++;
    }
  }

  if (matchedTokens === 0 && !isDictionaryMatch) {
    return -10;
  }

  if (isUzbekBook(book)) score += 16;
  if (book.downloadAllowed) score += 6;
  if (book.canReadOnline) score += 3;
  if (book.coverUrl) score += 1;

  return score;
}

async function search(queryValue) {
  const query = normalizeQuery(queryValue);

  if (query.length < 2) {
    return { books: [], totalFound: 0, message: "Kamida 2 ta belgi kiriting." };
  }

  if (blocked([query, newAlphabetToOldLatin(query), latinToCyrillicUz(query)])) {
    return {
      books: [],
      totalFound: 0,
      blocked: true,
      message: "Bu mavzu kutubxona qoidalariga ko‘ra qidiruvdan chiqarilgan."
    };
  }

  const { uzOldLat, uzNewLat, uzCyrillic, enPrimary, enSecondary, correctedQuery } = resolveSearchTerms(query);
  const isDictionaryMatch = Boolean(correctedQuery) || enPrimary !== uzOldLat;

  const encOldLat = encodeURIComponent(uzOldLat);
  const encNewLat = encodeURIComponent(uzNewLat);
  const encCyr = encodeURIComponent(uzCyrillic);
  const encEnPrimary = encodeURIComponent(enPrimary);
  const encEnSecondary = encodeURIComponent(enSecondary);

  const jobs = [
    // 1-3. Internet Archive: eski lotin, yangi alifbo (Ö, Ğ, Ş, Ç) va kirill
    {
      source: "archive_uz_old",
      promise: getJson(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${uzOldLat}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=20&page=1&output=json`
      )
    },
    {
      source: "archive_uz_new",
      promise: getJson(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${uzNewLat}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=15&page=1&output=json`
      )
    },
    {
      source: "archive_uz_cyr",
      promise: getJson(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${uzCyrillic}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=20&page=1&output=json`
      )
    },
    // 4-5. Open Library
    {
      source: "openlibrary_uz",
      promise: getJson(
        `https://openlibrary.org/search.json?q=${encOldLat}&limit=20&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`
      )
    },
    {
      source: "openlibrary",
      promise: getJson(
        `https://openlibrary.org/search.json?q=${encEnPrimary}&limit=25&fields=key,title,author_name,first_publish_year,subject,language,cover_i,ebook_access,has_fulltext,ia`
      )
    },
    // 6-7. Google Books
    {
      source: "google_uz",
      promise: getJson(
        `https://www.googleapis.com/books/v1/volumes?q=${encOldLat}&maxResults=20&printType=books`
      )
    },
    {
      source: "google",
      promise: getJson(
        `https://www.googleapis.com/books/v1/volumes?q=${encEnPrimary}&maxResults=25&printType=books`
      )
    },
    // 8. Project Gutenberg / Gutendex
    {
      source: "gutendex",
      promise: getJson(
        `https://gutendex.com/books/?search=${encEnSecondary}`
      )
    },
    // 9. OpenAlex
    {
      source: "openalex",
      promise: getJson(
        `https://api.openalex.org/works?search=${encEnPrimary}&filter=type:book,is_oa:true&per-page=15`
      )
    },
    // 10-11. O'zbekcha Wikisource va Vikipediya
    {
      source: "wikisource_uz",
      promise: getJson(
        `https://uz.wikisource.org/w/api.php?action=query&list=search&srsearch=${encOldLat}&srlimit=12&format=json&origin=*`
      )
    },
    {
      source: "wikipedia_uz",
      promise: getJson(
        `https://uz.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encCyr}&srlimit=10&format=json&origin=*`
      )
    },
    // 12. Internet Archive xalqaro
    {
      source: "archive",
      promise: getJson(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${enPrimary}) AND mediatype:(texts)`)}&fl[]=identifier,title,creator,year,subject,language&rows=20&page=1&output=json`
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
        const book = fromOpenLibrary(item, forceUz && isUzbekBook({ title: item.title, author: (item.author_name || []).join(" "), language: item.language }));
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else if (src === "google" || src === "google_uz") {
      for (const item of res.value.items || []) {
        const info = item.volumeInfo || {};
        const uzFlag = info.language === "uz" || isUzbekBook({ title: info.title, author: (info.authors || []).join(" "), description: info.description, language: [info.language] });
        const book = fromGoogleBooks(item, uzFlag);
        if (book.title && !blocked([book.title, book.author, ...book.subjects, book.description])) {
          collected.push(book);
        }
      }
    } else if (src === "archive" || src === "archive_uz_old" || src === "archive_uz_new" || src === "archive_uz_cyr") {
      const forceUz = src !== "archive";
      for (const doc of res.value.response?.docs || []) {
        const book = fromInternetArchive(doc, forceUz);
        if (book.title && !blocked([book.title, book.author, ...book.subjects])) {
          collected.push(book);
        }
      }
    } else if (src === "wikisource_uz") {
      for (const item of res.value.query?.search || []) {
        const book = fromUzWikipediaOrSource(item, "uz.wikisource.org", "O‘zbekcha Wikisource");
        if (book.title && !blocked([book.title, book.description])) {
          collected.push(book);
        }
      }
    } else if (src === "wikipedia_uz") {
      for (const item of res.value.query?.search || []) {
        const book = fromUzWikipediaOrSource(item, "uz.wikipedia.org", "O‘zbekcha Vikipediya");
        if (book.title && !blocked([book.title, book.description])) {
          collected.push(book);
        }
      }
    } else if (src === "gutendex") {
      for (const item of (res.value.results || []).slice(0, 20)) {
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
    }
  }

  if (!successfulRequests) {
    const error = new Error(
      "Kutubxona manbalari hozir javob bermadi. Internetni tekshirib, birozdan keyin qayta urinib ko‘ring."
    );
    error.status = 502;
    throw error;
  }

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

  const filtered = Array.from(byKey.values())
    .filter(book => relevance(book, uzNewLat, enPrimary, isDictionaryMatch) > -10);

  filtered.sort((a, b) =>
    relevance(b, uzNewLat, enPrimary, isDictionaryMatch) - relevance(a, uzNewLat, enPrimary, isDictionaryMatch) ||
    Number(isUzbekBook(b)) - Number(isUzbekBook(a)) ||
    Number(b.downloadAllowed) - Number(a.downloadAllowed) ||
    Number(b.canReadOnline) - Number(a.canReadOnline) ||
    String(a.title).localeCompare(String(b.title))
  );

  return {
    books: filtered.slice(0, 100),
    totalFound: filtered.length,
    correctedQuery,
    message: filtered.length === 0
      ? "Bu so‘rov bo‘yicha kitob topilmadi. Boshqa kalit so‘z bilan urinib ko‘ring."
      : "",
    sources: [
      { name: "Internet Archive (O‘zbekcha + Xalqaro)", url: "https://archive.org/" },
      { name: "Open Library", url: "https://openlibrary.org/" },
      { name: "Google Books", url: "https://books.google.com/" },
      { name: "Project Gutenberg (Badiiy romanlar)", url: "https://www.gutenberg.org/" },
      { name: "O‘zbekcha Wikisource / Vikipediya", url: "https://uz.wikisource.org/" },
      { name: "OpenAlex", url: "https://openalex.org/" }
    ],
    note: correctedQuery
      ? `So‘rov "${correctedQuery}" shaklida aniqlashtirilib qidirildi.`
      : "Badiiy romanlar, o‘zbek va jahon adabiyoti hamda ilmiy darsliklar mavzuga mos tarzda saralandi."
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
