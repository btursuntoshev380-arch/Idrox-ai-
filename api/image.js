
export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "Faqat POST so'rovi qabul qilinadi."
    });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        ok: false,
        error: "GEMINI_API_KEY topilmadi. Vercel sozlamalarini tekshiring."
      });
    }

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
        error: "Nimani chizish kerakligini yozing."
      });
    }

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text:
                "Create a high-quality image based on this description. " +
                "Follow the user's request carefully. Description: " + prompt
            }]
          }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"]
          }
        }),
        signal: AbortSignal.timeout(50000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Gemini API xatosi:", response.status, data);

      return res.status(502).json({
        ok: false,
        error: data?.error?.message || "Gemini rasm yarata olmadi.",
        status: response.status
      });
    }

    const parts =
      data?.candidates?.[0]?.content?.parts || [];

    const imagePart = parts.find(
      part => part.inlineData?.data
    );

    if (!imagePart) {
      return res.status(502).json({
        ok: false,
        error: "Gemini rasm qaytarmadi. Boshqa tavsif bilan urinib ko'ring."
      });
    }

    const mimeType =
      imagePart.inlineData.mimeType || "image/png";

    const image =
      `data:${mimeType};base64,${imagePart.inlineData.data}`;

    return res.status(200).json({
      ok: true,
      prompt,
      image,
      url: image,
      provider: "gemini"
    });

  } catch (error) {
    console.error("Gemini rasm xatosi:", error);

    return res.status(500).json({
      ok: false,
      error: error.name === "TimeoutError"
        ? "Gemini javob berishi uchun vaqt tugadi."
        : "Rasm yaratishda server xatosi: " + error.message
    });
  }
}
