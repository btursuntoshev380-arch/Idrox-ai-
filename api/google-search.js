export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const query = req.query.q || req.body?.q || req.body?.query;
    if (!query || !query.trim()) {
      return res.status(400).json({ error: "Qidiruv so'zi kiritilmadi" });
    }

    const apiKey = (process.env.GOOGLE_SEARCH_API_KEY || '').trim();
    const cx = (process.env.GOOGLE_SEARCH_CX || '').trim();

    if (!apiKey || !cx) {
      return res.status(500).json({
        error: 'Vercel muhitida GOOGLE_SEARCH_API_KEY yoki GOOGLE_SEARCH_CX topilmadi'
      });
    }

    const searchQuery = `${query.trim()} kitob pdf OR epub OR fb2`;
    const url = new URL('https://www.googleapis.com/customsearch/v1');
    url.searchParams.set('key', apiKey);
    url.searchParams.set('cx', cx);
    url.searchParams.set('q', searchQuery);
    url.searchParams.set('num', '10');

    const response = await fetch(url.toString());
    const data = await response.json();

    if (!response.ok || data.error) {
      return res.status(response.status || 400).json({
        error: data.error?.message || 'Google Search API xatoligi'
      });
    }

    const items = (data.items || []).map((item) => ({
      title: item.title,
      link: item.link,
      snippet: item.snippet,
      displayLink: item.displayLink
    }));

    return res.status(200).json({ items });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Server xatoligi' });
  }
}
