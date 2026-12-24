import type { Request, Response } from "express";
import { text } from "../../lib/query.ts";
import { hasSensitiveInfo } from "../../lib/sensitive.ts";
import { AiError, answerQuestion, recommendProducts } from "./ai.service.ts";

const MAX_MESSAGE = 300;

// Reads { message } and checks it before anything is sent to Gemini.
function readMessage(req: Request) {
  const message = text(req.body?.message);
  if (message.length < 2) throw new AiError(400, "Write a message first.");
  if (message.length > MAX_MESSAGE) {
    throw new AiError(400, `The message must be ${MAX_MESSAGE} characters or shorter.`);
  }
  if (hasSensitiveInfo(message)) {
    throw new AiError(
      400,
      "Please remove personal or payment information (email, phone, card number, password or order ID) and try again."
    );
  }
  return message;
}

// AiError messages are safe to show. Anything else is hidden, and the user's message is never logged.
function sendError(res: Response, error: unknown) {
  if (error instanceof AiError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error("AI request failed:", error instanceof Error ? error.name : "unknown error");
  return res
    .status(500)
    .json({ success: false, message: "Something went wrong. Please try again." });
}

// POST /ai/recommend { message } -> { success, answer, products }
export async function recommend(req: Request, res: Response) {
  try {
    const message = readMessage(req);
    // Only buyers have purchases to learn from. The id comes from the verified token.
    const buyerId = req.user?.role === "buyer" ? req.user.id : undefined;
    const result = await recommendProducts(message, buyerId);
    return res.json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error);
  }
}

// POST /ai/chat { message } -> { success, answer }
export async function chat(req: Request, res: Response) {
  try {
    const answer = await answerQuestion(readMessage(req));
    return res.json({ success: true, answer });
  } catch (error) {
    return sendError(res, error);
  }
}
