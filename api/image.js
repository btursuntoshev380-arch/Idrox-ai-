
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
              text: `Translate this image prompt into English. Return translation only:\n${text}`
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
    console.error("Gemini tarjima xatosi:", error.message);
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

    if (!account || !token) {
      return res.status(500).json({
        ok: false,
        error: "Cloudflare ACCOUNT_ID yoki API_TOKEN topilmadi."
      });
    }

    const english = await toEnglish(prompt);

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
        signal: AbortSignal.timeout(40000)
      }
    );

    const type = response.headers.get("content-type") || "";

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error("Cloudflare xatosi:", response.status, errorData);

      return res.status(502).json({
        ok: false,
        error: "Cloudflare rasm yaratolmadi.",
        details: errorData.errors || []
      });
    }

    let image;

    if (type.startsWith("image/")) {
      const buffer = Buffer.from(await response.arrayBuffer());
      image = `data:${type};base64,${buffer.toString("base64")}`;
    } else {
      const data = await response.json();
      const base64 = data?.result?.image;

      if (!base64) {
        return res.status(502).json({
          ok: false,
          error: "Cloudflare rasm ma'lumotini qaytarmadi."
        });
      }

      image = `data:image/png;base64,${base64}`;
    }

    return res.status(200).json({
      ok: true,
      prompt,
      image,
      url: image,
      provider: "cloudflare"
    });

  } catch (error) {
    console.error("Image API xatosi:", error);

    return res.status(500).json({
      ok: false,
      error: "Rasm yaratishda server xatosi yuz berdi."
    });
  }
        }
