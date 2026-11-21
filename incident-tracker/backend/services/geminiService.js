import dotenv from 'dotenv';
dotenv.config();

export const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';

/**
 * Call Google Gemini REST API with model selection and fallback support
 * @param {string} promptText
 * @param {string} requestedModel
 */
export async function callGeminiCodeReview(promptText, requestedModel) {
  if (!GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in backend environment.');
  }

  const candidateModels = [
    requestedModel,
    GEMINI_MODEL,
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash'
  ].filter(Boolean);

  let lastError = null;

  for (const model of candidateModels) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;
      
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: promptText }]
            }
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 2500
          }
        })
      });

      if (!response.ok) {
        const errorBody = await response.text();
        console.warn(`[Gemini] Model ${model} returned ${response.status}: ${errorBody}`);
        lastError = new Error(`Gemini API (${model}) failed with ${response.status}: ${errorBody}`);
        continue;
      }

      const data = await response.json();
      const generatedText = data.candidates?.[0]?.content?.parts?.[0]?.text;

      if (!generatedText) {
        lastError = new Error(`Gemini API returned empty candidate response for model ${model}`);
        continue;
      }

      return {
        text: generatedText,
        modelUsed: model
      };
    } catch (err) {
      console.warn(`[Gemini] Error invoking ${model}:`, err.message);
      lastError = err;
    }
  }

  throw lastError || new Error('Failed to call Gemini API candidates.');
}
