export const config = { maxDuration: 60 };

const ALLOWED_ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4"];

function normalizeAspectRatio(value) {
  const ratio = String(value || "1:1").trim();
  return ALLOWED_ASPECT_RATIOS.includes(ratio) ? ratio : "1:1";
}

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
          contents: [
            {
              parts: [
                {
                  text: `Translate this image prompt into concise English for image generation. Reply with translation only.\n\n${text}`
                }
              ]
            }
          ]
        }),
        signal: AbortSignal.timeout(5000)
      }
    );
    const data = await response.json().catch(() => ({}));
    const result = data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim();

    if (response.ok && result) return result;
  } catch (error) {
    console.warn("Tarjima xatosi:", error?.message);
  }
  return text;
}

async function generateWithGemini(englishPrompt, aspectRatio) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { image: null, reason: "GEMINI_API_KEY yo‘q" };

  const models = [
    process.env.GEMINI_IMAGE_MODEL,
    "gemini-2.5-flash-image",
    "gemini-2.0-flash-preview-image-generation"
  ].filter(Boolean);

  for (const model of [...new Set(models)]) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": key
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: englishPrompt.slice(0, 2000) }] }],
            generationConfig: {
              responseModalities: ["TEXT", "IMAGE"],
              imageConfig: { aspectRatio }
            }
          }),
          signal: AbortSignal.timeout(22000)
        }
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        console.warn("Gemini rasm xatosi:", model, response.status, data?.error?.message);
        continue;
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => p?.inlineData?.data);
      if (imgPart) {
        const mime = imgPart.inlineData.mimeType || "image/png";
        return { image: `data:${mime};base64,${imgPart.inlineData.data}`, reason: null };
      }
    } catch (error) {
      console.warn("Gemini rasm xatosi:", model, error?.message);
    }
  }

  return { image: null, reason: "Gemini rasm qaytarmadi" };
}

async function generateWithCloudflare(englishPrompt, steps = 4) {
  const account = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  const token = String(process.env.CLOUDFLARE_API_TOKEN || "").trim();
  if (!account || !token) return { image: null, reason: "Cloudflare kalitlari yo‘q" };
  if (!/^[0-9a-f]{32}$/i.test(account)) {
    return { image: null, reason: "CLOUDFLARE_ACCOUNT_ID noto‘g‘ri" };
  }

  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ prompt: englishPrompt.slice(0, 2000), steps }),
        signal: AbortSignal.timeout(20000)
      }
    );
    const data = await response.json().catch(() => ({}));
    if (response.ok && data?.result?.image) {
      return { image: `data:image/jpeg;base64,${data.result.image}`, reason: null };
    }
    return {
      image: null,
      reason: `Cloudflare ${response.status}: ${data?.errors?.[0]?.message || "xato"}`
    };
  } catch (error) {
    return { image: null, reason: error?.message || "Cloudflare ulanish xatosi" };
  }
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    const cf = await generateWithCloudflare("a red apple", 1);
    return res.status(200).json({
      natija: cf.image ? "Cloudflare ISHLAYAPTI" : "Cloudflare ishlamadi",
      sabab: cf.reason,
      geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY)
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Faqat POST so‘rovi qabul qilinadi." });
  }

  let body = {};
  if (typeof req.body === "string") {
    try {
      body = req.body ? JSON.parse(req.body) : {};
    } catch {
      return res.status(400).json({ error: "So‘rov matni noto‘g‘ri JSON formatda." });
    }
  } else {
    body = req.body || {};
  }

  try {
    const prompt = String(body.prompt || body.message || "")
      .replace(/^rasm\s*(yaratish|chiz(ish)?)\s*:\s*/i, "")
      .trim()
      .slice(0, 1500);

    if (!prompt) {
      return res.status(400).json({ error: "Rasm uchun tavsif yozing." });
    }

    const aspectRatio = normalizeAspectRatio(body.aspect_ratio || body.aspectRatio);
    const english = await toEnglish(prompt);
    const done = (image, provider) =>
      res.status(200).json({ ok: true, prompt, image, url: image, provider });

    // 1. Gemini
    const gem = await generateWithGemini(english, aspectRatio);
    if (gem.image) return done(gem.image, "gemini");

    // 2. Cloudflare Workers AI
    const cf = await generateWithCloudflare(english, 4);
    if (cf.image) return done(cf.image, "cloudflare");

    // 3. OpenRouter (faqat aniq yoqilgan bo‘lsa)
    if (process.env.ENABLE_OPENROUTER_IMAGES === "true" && process.env.OPENROUTER_API_KEY) {
      const model = process.env.OPENROUTER_IMAGE_MODEL || "google/gemini-3.1-flash-image";
      try {
        const response = await fetch("https://openrouter.ai/api/v1/images", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
            "Content-Type": "application/json",
            "X-Title": "IDROX AI"
          },
          body: JSON.stringify({ model, prompt: english, aspect_ratio: aspectRatio }),
          signal: AbortSignal.timeout(20000)
        });
        const data = await response.json().catch(() => ({}));
        const item = data?.data?.[0];
        const image = item?.b64_json
          ? `data:${item.media_type || "image/png"};base64,${item.b64_json}`
          : item?.url;
        if (response.ok && image) return done(image, "openrouter");
        console.warn("OpenRouter rasm xatosi:", response.status, data?.error?.message);
      } catch (error) {
        console.warn("OpenRouter rasm xatosi:", error?.message);
      }
    }

    return res.status(502).json({
      error: "Rasm yaratilmadi. Birozdan so‘ng qayta urinib ko‘ring.",
      details: { gemini: gem.reason, cloudflare: cf.reason }
    });
  } catch (err) {
    console.error("image.js xatosi:", err);
    return res.status(500).json({ error: "Rasm yaratishda server xatoligi yuz berdi." });
  }
}
