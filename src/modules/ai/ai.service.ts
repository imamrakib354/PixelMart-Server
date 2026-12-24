import type { Interactions } from "@google/genai";
import { gemini, geminiFallbackModel, geminiModel } from "../../config/gemini.ts";
import { hasSensitiveInfo } from "../../lib/sensitive.ts";
import { listActiveCategories } from "../category/category.service.ts";
import {
  findMatchingProducts,
  type BuyerPreferences,
  type MatchingProduct,
} from "../product/product.service.ts";
import { getBuyerPreferences, saveSearches } from "../recommendation/recommendation.service.ts";
import { recommendInstructions, supportInstructions } from "./ai.context.ts";
import { readSearchArguments, searchProductsTool, type ProductSearch } from "./ai.tools.ts";
import { readSimpleSearch } from "./simple-search.ts";

const TIMEOUT_MS = 20_000;
const MAX_SEARCHES = 3;
const MAX_PRODUCTS = 6;

/** An error whose message is safe to show to the user. */
export class AiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type GeminiRequest = {
  system_instruction: string;
  input: string | Interactions.Step[];
  tools?: Interactions.Tool[];
  tool_choice?: "auto" | "none";
  response_format?: Interactions.TextResponseFormat;
};

// Sends one request to Gemini. store: false = Google does not keep the conversation.
// maxRetries is 0 because the SDK can wait very long between its own retries.
function sendToGemini(model: string, { tool_choice, ...request }: GeminiRequest) {
  return gemini.interactions.create(
    {
      model,
      store: false,
      ...request,
      generation_config: {
        thinking_level: "low",
        max_output_tokens: 4096,
        ...(tool_choice ? { tool_choice } : {}),
      },
    },
    { timeout: TIMEOUT_MS, maxRetries: 0 }
  );
}

type GeminiReply = { interaction: Awaited<ReturnType<typeof sendToGemini>>; model: string };

// Asks the main model. If that fails, the fallback model gets the same request.
// The reply names the model that answered, so a second request can start with that one.
async function askGemini(request: GeminiRequest, model = geminiModel): Promise<GeminiReply> {
  try {
    return { interaction: await sendToGemini(model, request), model };
  } catch (error) {
    // Only the kind of error is logged: the full error can contain the request.
    const { name, status } = error as { name?: string; status?: number };
    const isFallback = model === geminiFallbackModel;
    console.error(
      `Gemini ${isFallback ? "fallback" : "main"} model failed:`,
      name,
      status ?? "no response"
    );
    if (geminiFallbackModel && !isFallback) return askGemini(request, geminiFallbackModel);

    if (status === 429) {
      throw new AiError(429, "The AI assistant has reached its limit for now. Please try again later.");
    }
    throw new AiError(503, "The AI assistant is not available right now. Please try again.");
  }
}

/* ---------- Help Center ---------- */

export async function answerQuestion(message: string) {
  const { interaction } = await askGemini({
    system_instruction: supportInstructions,
    input: message,
  });
  // The page shows plain text, so bold markers are removed if Gemini still adds them.
  const answer = interaction.output_text?.replaceAll("**", "").trim();
  if (!answer) throw new AiError(502, "The AI assistant could not answer. Please try again.");
  return answer;
}

/* ---------- Product recommendation ---------- */

// The only product data Gemini receives: public facts, no seller, file path or link.
function productSummary(product: MatchingProduct) {
  return {
    productId: product.id,
    name: product.name,
    category: product.category.name,
    // Sellers write this text, so contact details in it are not passed on.
    description: hasSensitiveInfo(product.shortDescription) ? "" : product.shortDescription,
    tags: product.tags.filter((tag) => !hasSensitiveInfo(tag)),
    fileType: product.fileType,
    priceBdt: (product.discountPricePaisa ?? product.pricePaisa) / 100,
    rating: product.averageRating,
    reviews: product.totalReviews,
    sales: product.totalSales,
    // Names of people are not sent, only the fact that the user named this creator.
    byRequestedCreator: product.bySeller,
  };
}

// The JSON Gemini must answer with. Only the ids we found are allowed.
function recommendationFormat(productIds: string[]): Interactions.TextResponseFormat {
  return {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        answer: { type: "string" },
        recommendations: {
          type: "array",
          maxItems: MAX_PRODUCTS,
          items: {
            type: "object",
            properties: {
              productId: { type: "string", enum: productIds },
              reason: { type: "string" },
            },
            required: ["productId", "reason"],
          },
        },
      },
      required: ["answer", "recommendations"],
    },
  };
}

type Recommendation = { answer: string; recommendations: { productId: string; reason: string }[] };

function readRecommendation(json: string | undefined): Recommendation {
  try {
    const data = JSON.parse(json ?? "");
    if (typeof data.answer === "string" && Array.isArray(data.recommendations)) return data;
  } catch {
    // Not JSON; handled below.
  }
  throw new AiError(502, "The AI could not choose products. Please try again.");
}

// What the website shows: the public product and the reason.
function toCard({ shortDescription, tags, bySeller, ...card }: MatchingProduct, reason: string) {
  return { ...card, reason };
}

const isBangla = (message: string) => /[\u0980-\u09FF]/.test(message);

// The result when the AI could not choose: the matches from our own search, without reasons.
function withoutAi(products: MatchingProduct[], message: string) {
  const [some, none] = isBangla(message)
    ? [
        "PixelMart AI এখন ব্যস্ত, তাই আপনার কথার সাথে সবচেয়ে মেলে এমন পণ্যগুলো দেখানো হলো।",
        "PixelMart AI এখন ব্যস্ত, আর এই শব্দগুলোর সাথে কোনো পণ্য মেলেনি। অন্য শব্দে লিখুন অথবা পরে আবার চেষ্টা করুন।",
      ]
    : [
        "PixelMart AI is busy right now, so these are the closest matches for your words.",
        "PixelMart AI is busy right now, and no product matches these words. Try other words or ask again later.",
      ];
  return {
    answer: products.length ? some : none,
    products: products.map((product) => toCard(product, "")),
  };
}

/** Finds products with the AI. When the AI cannot be used, a simple word search answers instead. */
export async function recommendProducts(message: string, buyerId?: string) {
  const preferences = buyerId ? await getBuyerPreferences(buyerId) : undefined;
  try {
    return await searchWithAi(message, buyerId, preferences);
  } catch (error) {
    const search = error instanceof AiError ? readSimpleSearch(message) : null;
    if (!search) throw error;

    if (buyerId) await saveSearches(buyerId, [search]);
    const products = await findMatchingProducts({ ...search, limit: MAX_PRODUCTS }, preferences);
    return withoutAi(products, message);
  }
}

async function searchWithAi(message: string, buyerId?: string, preferences?: BuyerPreferences) {
  const inBangla = isBangla(message);
  const categories = await listActiveCategories();
  const slugs = categories.map((category) => category.slug);
  const tools = [searchProductsTool(slugs)];

  // 1. Gemini reads the message and asks for searchProducts with the right arguments.
  const history: Interactions.Step[] = [
    { type: "user_input", content: [{ type: "text", text: message }] },
  ];
  const { interaction: first, model } = await askGemini({
    system_instruction: recommendInstructions,
    input: history,
    tools,
    tool_choice: "auto",
  });
  const calls = first.steps.filter((step) => step.type === "function_call");
  if (calls.length === 0) {
    return {
      answer: inBangla
        ? "আমি ডিজিটাল পণ্য খুঁজতে সাহায্য করি। আপনার কী দরকার লিখুন, যেমন: ১৫০০ টাকার মধ্যে একটি ওয়েবসাইট টেমপ্লেট।"
        : "I can help you find digital products. Tell me what you need, for example: a website template under 1500 taka.",
      products: [],
    };
  }

  // 2. We check the arguments and search MongoDB ourselves. No other function is ever run.
  const found = new Map<string, MatchingProduct>();
  const limit = Math.floor(MAX_PRODUCTS / Math.min(calls.length, MAX_SEARCHES));
  const results: Interactions.Step[] = [];
  const searches: ProductSearch[] = [];
  for (const [index, call] of calls.entries()) {
    const search =
      call.name === "searchProducts" && index < MAX_SEARCHES
        ? readSearchArguments(call.arguments, slugs)
        : null;
    if (search) searches.push(search);
    const products = search ? await findMatchingProducts({ ...search, limit }, preferences) : [];
    for (const product of products) found.set(product.id, product);
    results.push({
      type: "function_result",
      name: call.name,
      call_id: call.id,
      is_error: !search,
      result: JSON.stringify(
        search ? { products: products.map(productSummary) } : { error: "This search is not allowed." }
      ),
    });
  }

  if (buyerId) await saveSearches(buyerId, searches);

  if (found.size === 0) {
    return {
      answer: inBangla
        ? "এই চাহিদার সাথে মেলে এমন কোনো পণ্য পাইনি। বাজেট, রেটিং বা ফাইলের ধরন বদলে আবার চেষ্টা করুন।"
        : "I could not find a product that matches this. Try a different budget, rating or file type, or describe it in other words.",
      products: [],
    };
  }

  // 3. Gemini gets the results and chooses. Nothing is stored at Google, so the whole history of
  //    this one request is sent again. tool_choice "none" makes this the last call: no loop.
  let choice: Recommendation;
  try {
    const { interaction: second } = await askGemini(
      {
        system_instruction: recommendInstructions,
        input: [...history, ...first.steps, ...results],
        tools,
        tool_choice: "none",
        response_format: recommendationFormat([...found.keys()]),
      },
      model
    );
    choice = readRecommendation(second.output_text);
  } catch {
    return withoutAi([...found.values()], message);
  }

  // 4. Names, prices and pictures come from the database. Gemini only adds the order and reasons.
  const products = [];
  for (const { productId, reason } of choice.recommendations) {
    const product = found.get(productId);
    if (!product) continue; // unknown or repeated id
    found.delete(productId);
    products.push(toCard(product, String(reason).slice(0, 300)));
  }
  return { answer: choice.answer.slice(0, 600), products };
}
