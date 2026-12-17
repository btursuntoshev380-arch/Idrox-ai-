export const config = { maxDuration: 60 };

const ALLOWED_ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4"];

function normalizeAspectRatio(value) {
  const ratio = String(value || "1:1").trim();
  return ALLOWED_ASPECT_RATIOS.includes(ratio) ? ratio : "1:1";
}

// Rasm xizmatlari o‘zbekchani yomon tushunadi, shuning uchun tavsif inglizchaga o‘giriladi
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
          contents: [
            {
              parts: [
                {
                  text: `Translate this image description (Uzbek or Russian or English) into English. Reply with the translation only.\n\n${text}`
                }
              ]
            }
          ]
        }),
        signal: AbortSignal.timeout(4000)
      }
    );
    const data = await response.json();
    const result = data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim();

    if (response.ok && result) return result;
    console.warn("Tarjima xatosi:", response.status, data?.error?.message);
  } catch (error) {
    console.warn("Tarjima xatosi:", error?.message);
  }

  return text;
}

async function generateWithGemini(englishPrompt, aspectRatio) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

  const model = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [{ text: englishPrompt.slice(0, 2000) }]
            }
          ],
          generationConfig: {
            responseModalities: ["IMAGE"],
            imageConfig: { aspectRatio }
          }
        }),
        signal: AbortSignal.timeout(25000)
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.warn("Gemini rasm xatosi:", response.status, data?.error?.message);
      return null;
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p) => p?.inlineData?.data);
    if (!imgPart) return null;

    const mime = imgPart.inlineData.mimeType || "image/png";
    return `data:${mime};base64,${imgPart.inlineData.data}`;
  } catch (error) {
    console.warn("Gemini rasm xatosi:", error?.message);
    return null;
  }
}

async function checkCloudflare() {
  const account = String(process.env.CLOUDFLARE_ACCOUNT_ID || "");
  const token = String(process.env.CLOUDFLARE_API_TOKEN || "");

  if (!account) {
    return { natija: "CLOUDFLARE_ACCOUNT_ID topilmadi. Vercel'ga qo‘shib, Redeploy qiling." };
  }
  if (!token) {
    return { natija: "CLOUDFLARE_API_TOKEN topilmadi. Vercel'ga qo‘shib, Redeploy qiling." };
  }
  if (!/^[0-9a-f]{32}$/i.test(account)) {
    return { natija: "CLOUDFLARE_ACCOUNT_ID noto‘g‘ri: 32 ta harf-raqam bo‘lishi kerak, bo‘sh joysiz." };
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
        body: JSON.stringify({ prompt: "a red apple", steps: 1 }),
        signal: AbortSignal.timeout(20000)
      }
    );
    const data = await response.json().catch(() => ({}));
    if (response.ok && data?.result?.image) {
      return { natija: "Cloudflare ISHLAYAPTI" };
    }
    return {
      natija: "Cloudflare xato qaytardi",
      status: response.status,
      sabab: data?.errors?.[0]?.message
    };
  } catch (error) {
    return {
      natija: "Cloudflare'ga ulanib bo‘lmadi",
      sabab: error?.message
    };
  }
}

export default async function handler(req, res) {
  // Tekshiruv: brauzerda /api/image manzilini oching. Kalit qiymatlari ko‘rsatilmaydi.
  if (req.method === "GET") {
    return res.status(200).json(await checkCloudflare());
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
    const done = (image) => res.status(200).json({ ok: true, prompt, image, url: image });

    // 1. Cloudflare Workers AI
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;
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
            body: JSON.stringify({ prompt: english.slice(0, 2000), steps: 4 }),
            signal: AbortSignal.timeout(20000)
          }
        );
        const data = await response.json().catch(() => ({}));
        if (response.ok && data?.result?.image) {
          return done(`data:image/jpeg;base64,${data.result.image}`);
        }
        console.warn("Cloudflare rasm xatosi:", response.status, data?.errors?.[0]?.message);
      } catch (error) {
        console.warn("Cloudflare rasm xatosi:", error?.message);
      }
    }

    // 2. To‘g‘ridan-to‘g‘ri Gemini API
    const geminiImage = await generateWithGemini(english, aspectRatio);
    if (geminiImage) return done(geminiImage);

    // 3. OpenRouter zaxirasi
    const apiKey = process.env.OPENROUTER_API_KEY;
    const model = process.env.OPENROUTER_IMAGE_MODEL || "google/gemini-3.1-flash-image";
    if (apiKey) {
      try {
        const response = await fetch("https://openrouter.ai/api/v1/images", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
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

        if (response.ok && image) return done(image);
        console.warn("OpenRouter rasm xatosi:", response.status, data?.error?.message);
      } catch (error) {
        console.warn("OpenRouter rasm xatosi:", error?.message);
      }
    } else {
      console.warn("OPENROUTER_API_KEY sozlanmagan");
    }

    // 4. Pollinations zaxirasi
    try {
      const response = await fetch(
        `https://image.pollinations.ai/prompt/${encodeURIComponent(english)}?nologo=true`,
        { signal: AbortSignal.timeout(15000) }
      );
      const type = response.headers.get("content-type") || "";
      if (response.ok && type.startsWith("image/")) {
        const buffer = Buffer.from(await response.arrayBuffer());
        return done(`data:${type};base64,${buffer.toString("base64")}`);
      }
      console.warn("Pollinations xatosi:", response.status, type);
    } catch (error) {
      console.warn("Pollinations xatosi:", error?.message);
    }

    return res.status(502).json({ error: "Rasm yaratilmadi. Birozdan so‘ng qayta urinib ko‘ring." });
  } catch (err) {
    console.error("image.js xatosi:", err);
    return res.status(500).json({ error: "Rasm yaratishda server xatoligi yuz berdi." });
  }
}
