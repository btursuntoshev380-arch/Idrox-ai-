export default async function handler(req, res) {
  const q = String(req.query?.q || "").trim().slice(0, 200);
  const key = process.env.TAVILY_API_KEY;
  if (!q || !key) return res.status(200).json({ books: [] });
  try {
    const r = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        api_key: key,
        query: `${q} kitob pdf`,
        max_results: 8,
        include_domains: ["ziyouz.com", "natlib.uz", "ziyonet.uz", "openstax.org", "gutenberg.org", "doabooks.org", "archive.org"]
      })
    });
    const data = await r.json();
    // So'rovga mos kelmaydigan natijalarni tashlab yuboradi
    const norm = (v) => String(v || "").toLowerCase().replace(/[‘’ʻʼ'`_-]/g, "");
    const words = norm(q).split(/\s+/).filter((w) => w.length > 2);
    const relevant = (data.results || []).filter((x) => {
      const hay = norm(`${x.title} ${x.url} ${x.content}`);
      return words.every((w) => hay.includes(w));
    });
    const books = relevant.map((x) => {
      const isPdf = /\.pdf($|\?)/i.test(x.url);
      return {
        title: x.title && !/^https?:/i.test(x.title) ? x.title : q,
        source: new URL(x.url).hostname,
        snippet: new URL(x.url).hostname,
        directFileUrl: isPdf ? x.url : "",
        openUrl: x.url
      };
    });
    return res.status(200).json({ books });
  } catch {
    return res.status(200).json({ books: [] });
  }
}
