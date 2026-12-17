
export const config = { maxDuration: 60 };

// O'zbekcha tavsifni inglizchaga tarjima qilish
async function toEnglish(text) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return text;

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key
        },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `Translate this image description into English. Return translation only:\n${text}`
            }]
          }]
        }),
        signal: AbortSignal.timeout(8000)
      }
    );

    const data = await response.json();
    const result = data?.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "").join("").trim();

    if (response.ok && result) return result;
  } catch (error) {
    console.warn("Gemini tarjima xatosi:", error.message);
  }

  return text;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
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
        error: "Rasm uchun tavsif yozing."
      });
    }

    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;

    const english = await toEnglish(prompt);

    const done = (image) => res.status(200).json({
      ok: true,
      prompt,
      image,
      url: image
    });

    // 1. CLOUDFLARE WORKERS AI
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
            signal: AbortSignal.timeout(35000)
          }
        );

        const contentType = response.headers.get("content-type") || "";

        if (response.ok && contentType.startsWith("image/")) {
          const buffer = Buffer.from(await response.arrayBuffer());
          return done(
            `data:${contentType};base64,${buffer.toString("base64")}`
          );
        }

        const data = await response.json().catch(() => ({}));
        const image = data?.result?.image;

        if (response.ok && image) {
          return done(`data:image/png;base64,${image}`);
        }

        console.error(
          "Cloudflare xatosi:",
          response.status,
          JSON.stringify(data?.errors || data).slice(0, 1000)
        );

      } catch (error) {
        console.error("Cloudflare ulanish xatosi:", error.message);
      }
    } else {
      console.error("Cloudflare ACCOUNT_ID yoki TOKEN mavjud emas");
    }

    // 2. POLLINATIONS ZAXIRA XIZMATI
    try {
      const response = await fetch(
        `https://image.pollinations.ai/prompt/${encodeURIComponent(english)}?nologo=true`,
        {
          signal: AbortSignal.timeout(20000)
        }
      );

      const type = response.headers.get("content-type") || "";

      if (response.ok && type.startsWith("image/")) {
        const buffer = Buffer.from(await response.arrayBuffer());

        return done(
          `data:${type};base64,${buffer.toString("base64")}`
        );
      }

      console.error("Pollinations xatosi:", response.status, type);

    } catch (error) {
      console.error("Pollinations xatosi:", error.message);
    }

    return res.status(502).json({
      error: "Cloudflare va zaxira rasm xizmati ishlamadi. Vercel Logs orqali xatoni tekshiring."
    });

  } catch (error) {
    console.error("image.js xatosi:", error);

    return res.status(500).json({
      error: "Rasm yaratishda server xatoligi yuz berdi."
    });
  }
}
