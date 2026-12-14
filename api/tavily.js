
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "TAVILY_API_KEY sozlanmagan" });
  }

  try {
    const { query, max_results = 8 } = req.body || {};
    if (!query) {
      return res.status(400).json({ error: "Query kiritilmagan" });
    }

    const r = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        query,
        max_results,
        search_depth: "basic"
      })
    });

    const data = await r.json();
    return res.status(r.status).json(data);
  } catch (err) {
    return res.status(500).json({ error: err.message || "Tavily so‘rovida xato" });
  }
}
