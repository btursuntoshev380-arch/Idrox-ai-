export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Faqat GET yoki POST so‘rov ruxsat etilgan" });
  }

  const query =
    req.method === "POST"
      ? String(req.body?.query || req.body?.q || req.body?.message || "").trim()
      : String(req.query?.q || req.query?.query || "").trim();

  if (!query) {
    return res.status(400).json({ error: "Qidiruv so‘zini kiriting" });
  }

  const apiKey = process.env.GOOGLE_SEARCH_API_KEY || process.env.GOOGLE_API_KEY;
  const cx = process.env.GOOGLE_SEARCH_CX;

  if (!apiKey || !cx) {
    return res.status(500).json({
      error: "Serverda GOOGLE_SEARCH_API_KEY yoki GOOGLE_SEARCH_CX sozlanmagan",
    });
  }

  try {
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    url.searchParams.set("key", apiKey);
    url.searchParams.set("cx", cx);
    url.searchParams.set("q", query);
    url.searchParams.set("num", "8");

    const response = await fetch(url.toString());
    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || "Google qidiruv API xatosi",
      });
    }

    const results = Array.isArray(data.items)
      ? data.items.map((item) => ({
          title: item.title || "Nomsiz sahifa",
          link: item.link || "",
          snippet: item.snippet || "",
          displayLink: item.displayLink || "",
        }))
      : [];

    const reply = results.length
      ? results
          .map((r, idx) => `${idx + 1}. **${r.title}**\n${r.snippet}\n${r.link}`)
          .join("\n\n")
      : "Bu so‘rov bo‘yicha internetdan natija topilmadi.";

    return res.status(200).json({
      query,
      results,
      reply,
      text: reply,
    });
  } catch (err) {
    return res.status(500).json({
      error: "Qidiruv vaqtida server xatosi yuz berdi",
      details: err.message,
    });
  }
}
