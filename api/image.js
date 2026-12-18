
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Faqat POST so'rovi qabul qilinadi"
    });
  }

  try {
    const API_KEY = process.env.GEMINI_API_KEY;
    const MODEL = (
      process.env.GEMINI_IMAGE_MODEL ||
      "gemini-nano-banana-3"
    ).trim().replace(/^models\//, "");

    if (!API_KEY) {
      return res.status(500).json({
        success: false,
        error: "GEMINI_API_KEY topilmadi"
      });
    }

    const { prompt, image } = req.body || {};

    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return res.status(400).json({
        success: false,
        error: "Rasm tavsifini kiriting"
      });
    }

    const parts = [{ text: prompt.trim() }];

    // Ixtiyoriy: mavjud rasmni tahrirlash
    if (image?.data && image?.mimeType) {
      if (!image.mimeType.startsWith("image/")) {
        return res.status(400).json({
          success: false,
          error: "Faqat rasm fayli qabul qilinadi"
        });
      }

      parts.push({
        inlineData: {
          mimeType: image.mimeType,
          data: image.data
        }
      });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": API_KEY
        },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts
          }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"]
          }
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      console.error("Gemini API error:", result);

      const status = response.status;

      let message = "Rasm yaratishda xatolik";

      if (status === 429) {
        message = "Bepul API limiti tugadi. Keyinroq urinib ko'ring.";
      } else if (status === 404) {
        message = "Model topilmadi. Model nomini tekshiring.";
      } else if (status === 403) {
        message = "API kalit yoki ruxsat bilan bog'liq xato.";
      } else if (status === 400) {
        message = result.error?.message || "So'rov noto'g'ri.";
      }

      return res.status(status).json({
        success: false,
        error: message
      });
    }

    const responseParts =
      result.candidates?.[0]?.content?.parts || [];

    const imagePart = responseParts.find(
      part => part.inlineData?.data
    );

    if (!imagePart) {
      return res.status(502).json({
        success: false,
        error: "Gemini rasm qaytarmadi. Model javobini tekshiring."
      });
    }

    return res.status(200).json({
      success: true,
      image: `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`,
      mimeType: imagePart.inlineData.mimeType,
      prompt: prompt.trim(),
      message: "IDROX AI rasm yaratdi!"
    });

  } catch (error) {
    console.error("IDROX IMAGE ERROR:", error);

    return res.status(500).json({
      success: false,
      error: "Server bilan bog'lanishda xatolik."
    });
  }
}
