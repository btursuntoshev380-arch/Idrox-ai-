
export const config = { maxDuration: 60 };

async function toEnglish(text) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return text;

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key
        },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `Translate this image prompt into English. Return only the translation:\n${text}`
            }]
          }]
        }),
        signal: AbortSignal.timeout(6000)
      }
    );

    const data = await response.json();
    const result = data?.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "").join("").trim();

    if (response.ok && result) return result;
  } catch (e) {
    console.warn("Gemini tarjima:", e.message);
  }

  return text;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "Faqat POST so'rovi qabul qilinadi."
    });
  }

  try {
    const body = typeof req.body === "string"
      ? JSON.parse(req.body)
      : (req.body || {});

    const prompt = String(body.prompt || body.message || "")
      .replace(/^rasm\s*(yaratish|chiz(ish)?)\s*:\s*/i, "")
      .trim()
      .slice(0, 1500);

    if (!prompt) {
      return res.status(400).json({
        ok: false,
        error: "Rasm tavsifini yozing."
      });
    }

    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;
    const english = await toEnglish(prompt);

    // 1. Cloudflare Workers AI
    if (account && token) {
      try {
        const response = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              prompt: english.slice(0, 2000),
              steps: 4
            }),
            signal: AbortSignal.timeout(25000)
          }
        );

        const type = response.headers.get("content-type") || "";

        if (response.ok && type.startsWith("image/")) {
          const buffer = Buffer.from(await response.arrayBuffer());
          const image = `data:${type};base64,${buffer.toString("base64")}`;

          return res.status(200).json({
            ok: true,
            prompt,
            image,
            url: image,
            provider: "cloudflare"
          });
        }

        const data = await response.json().catch(() => ({}));
        const base64 = data?.result?.image;

        if (response.ok && base64) {
          const image = `data:image/png;base64,${base64}`;

          return res.status(200).json({
            ok: true,
            prompt,
            image,
            url: image,
            provider: "cloudflare"
          });
        }

        console.error("Cloudflare:", response.status, data);
      } catch (e) {
        console.error("Cloudflare xatosi:", e.message);
      }
    }

    // 2. Pollinations zaxira xizmati
    const pollinationsUrl =
      `https://image.pollinations.ai/prompt/${encodeURIComponent(english)}?nologo=true`;

    return res.status(200).json({
      ok: true,
      prompt,
      image: pollinationsUrl,
      url: pollinationsUrl,
      provider: "pollinations"
    });

  } catch (error) {
    console.error("IMAGE API:", error);

    return res.status(500).json({
      ok: false,
      error: "Rasm yaratishda server xatosi."
    });
  }
}
