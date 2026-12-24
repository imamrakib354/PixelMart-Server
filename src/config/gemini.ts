import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_AI_MODEL;

if (!apiKey || !model) {
  throw new Error("GEMINI_API_KEY and GEMINI_AI_MODEL are required");
}

// One shared client for the whole app. The key stays on the server and must never be logged.
export const gemini = new GoogleGenAI({ apiKey });

export const geminiModel = model;

// Optional: used when the main model fails, for example because its daily limit is reached.
export const geminiFallbackModel = process.env.GEMINI_FALLBACK_MODEL;
