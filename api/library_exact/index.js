export default async function handler(req, res) {
  const q = String(req.query?.q || req.body?.q || "").trim();
  if (!q) {
    return res.status(400).json({ error: "Qidiruv so‘zini kiriting" });
  }

  const blocked = [
    "religion", "religious", "islam", "islamic", "muslim",
    "quran", "koran", "hadith", "bible", "christian",
    "christianity", "judaism", "jewish", "hinduism",
    "buddhism", "tafsir", "fiqh", "theology", "diniy",
    "islom", "islomiy", "quron", "qur'on", "hadis",
    "bibliya", "xristian", "yahudiy", "buddizm",
    "dinshunoslik", "politics", "political", "government",
    "election", "parliament", "president", "ideology",
    "communism", "socialism", "fascism", "geopolitics",
    "siyosat", "siyosiy", "saylov", "parlament",
    "prezident", "hukumat", "mafkur", "kommunizm",
    "sotsializm", "fashizm", "terrorizm", "ekstremizm",
    "terrorism", "violent extremism"
  ];

  const isBlockedText = (text) => {
    const lower = String(text || "").toLowerCase();
    return blocked.some((w) => lower.includes(w));
  };

  if (isBlockedText(q)) {
    return res.status(200).json({
      query: q,
      books: [],
      results: [],
      message: "Bu mavzu kutubxona qoidalariga ko‘ra taqiqlangan.",
    });
  }

  const books = [];
  const apiKey = process.env.GOOGLE_SEARCH_API_KEY || process.env.GOOGLE_API_KEY;
  const cx = process.env.GOOGLE_SEARCH_CX;

  // 1. Google Search API: O'zbek adabiy saytlari va PDF kitoblar
  if (apiKey && cx) {
    try {
      const uzQuery = `${q} (site:ziyouz.com OR site:ziyonet.uz OR site:sherlari.uz OR site:bilimlar.uz OR site:qogozcha.uz OR filetype:pdf)`;
      const gUrl = new URL("https://www.googleapis.com/customsearch/v1");
      gUrl.searchParams.set("key", apiKey);
      gUrl.searchParams.set("cx", cx);
      gUrl.searchParams.set("q", uzQuery);
      gUrl.searchParams.set("num", "8");

      const gRes = await fetch(gUrl.toString());
      const gData = await gRes.json();

      if (Array.isArray(gData.items)) {
        for (const item of gData.items) {
          const title = item.title || "Nomsiz manba";
          const snippet = item.snippet || "";
          const link = item.link || "";

          if (isBlockedText(`${title} ${snippet}`)) continue;

          const isPdf =
            link.toLowerCase().endsWith(".pdf") ||
            item.fileFormat === "PDF/Adobe Acrobat";

          books.push({
            id: `google_${Buffer.from(link).toString("base64").slice(0, 16)}`,
            title,
            author: item.displayLink || "O‘zbek adabiy manbasi",
            source: item.displayLink || "Google Qidiruv",
            description: snippet,
            openUrl: link,
            canReadOnline: true,
            downloadAllowed: isPdf,
            downloadLinks: isPdf ? [{ format: "PDF", url: link }] : [],
            accessNote: isPdf
              ? "To‘g‘ridan-to‘g‘ri PDF fayl topildi"
              : "Manba sahifasida o‘qish yoki yuklab olish mumkin",
          });
        }
      }
    } catch (err) {
      console.error("Google search error:", err);
    }
  }

  // 2. Open Library qidiruvi (Internet Archive olib tashlangan)
  try {
    const olUrl = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=6`;
    const olRes = await fetch(olUrl);
    const olData = await olRes.json();

    if (Array.isArray(olData.docs)) {
      for (const doc of olData.docs) {
        const title = doc.title || "Nomsiz kitob";
        const author = Array.isArray(doc.author_name)
          ? doc.author_name.join(", ")
          : "Muallif ko‘rsatilmagan";
        const subjects = Array.isArray(doc.subject) ? doc.subject.slice(0, 10) : [];

        if (isBlockedText(`${title} ${author} ${subjects.join(" ")}`)) continue;

        const coverUrl = doc.cover_i
          ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
          : "";

        books.push({
          id: doc.key || `ol_${doc.cover_i || Math.random()}`,
          title,
          author,
          year: doc.first_publish_year || "",
          source: "Open Library",
          coverUrl,
          subjects,
          openUrl: doc.key ? `https://openlibrary.org${doc.key}` : "",
          canReadOnline: Boolean(doc.has_fulltext),
          downloadAllowed: false,
          downloadLinks: [],
          accessNote: "Open Library katalogidagi kitob sahifasi",
        });
      }
    }
  } catch (err) {
    console.error("Open Library error:", err);
  }

  return res.status(200).json({
    query: q,
    books,
    results: books,
  });
}
