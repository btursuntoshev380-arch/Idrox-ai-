export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Faqat POST so‘rovi qabul qilinadi." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const rawPrompt = String(body.prompt || body.message || "")
      .replace(/^rasm\s*(yaratish|chiz(ish)?)\s*:\s*/i, "")
      .trim();

    if (!rawPrompt) {
      return res.status(400).json({ error: "Rasm uchun tavsif yozing." });
    }

    const model = String(
      body.model || process.env.OPENROUTER_IMAGE_MODEL || "google/gemini-3.1-flash-image"
    ).trim();
    const aspectRatio = String(body.aspect_ratio || body.aspectRatio || "1:1").trim();
    const apiKey = process.env.OPENROUTER_API_KEY;

    if (apiKey) {
      try {
        const response = await fetch("https://openrouter.ai/api/v1/images", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": req.headers.origin || "https://idrox-ai.vercel.app",
            "X-Title": "IDROX AI"
          },
          body: JSON.stringify({
            model,
            prompt: rawPrompt,
            aspect_ratio: aspectRatio
          })
        });

        const data = await response.json().catch(() => ({}));
        const item = Array.isArray(data?.data) ? data.data[0] : null;
        const imageSrc = item?.b64_json
          ? `data:image/png;base64,${item.b64_json}`
          : (item?.url || null);

        if (response.ok && imageSrc) {
          return res.status(200).json({
            ok: true,
            prompt: rawPrompt,
            image: imageSrc,
            url: imageSrc
          });
        }
      } catch (_) {
        // Tarmoq yoki API xatosida quyidagi zaxira havolaga o‘tadi
      }
    }

    const fallbackUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(rawPrompt)}?nologo=true`;
    return res.status(200).json({
      ok: true,
      prompt: rawPrompt,
      image: fallbackUrl,
      url: fallbackUrl
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Rasm yaratishda server xatoligi yuz berdi."
    });
  }
}
