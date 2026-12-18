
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
      error: "POST method required"
    });
  }

  try {
    const API_KEY = process.env.GEMINI_API_KEY;
    const MODEL = process.env.GEMINI_IMAGE_MODEL;

    if (!API_KEY || !MODEL) {
      throw new Error("Gemini environment variables missing");
    }

    const { prompt } = req.body || {};

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({
        success: false,
        error: "Rasm tavsifini kiriting"
      });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent?key=${encodeURIComponent(API_KEY)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: prompt.trim()
            }]
          }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"]
          }
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      console.error("Gemini error:", result);

      return res.status(response.status).json({
        success: false,
        error: result.error?.message || "Gemini API xatosi"
      });
    }

    const parts = result.candidates?.[0]?.content?.parts || [];

    const imagePart = parts.find(
      part => part.inlineData?.data
    );

    if (!imagePart) {
      return res.status(502).json({
        success: false,
        error: "Model rasm qaytarmadi"
      });
    }

    const image = imagePart.inlineData;

    return res.status(200).json({
      success: true,
      image: `data:${image.mimeType};base64,${image.data}`,
      mimeType: image.mimeType,
      message: "IDROX AI rasm yaratdi!"
    });

  } catch (error) {
    console.error("IDROX IMAGE:", error);

    return res.status(500).json({
      success: false,
      error: error.message || "Server xatosi"
    });
  }
}
