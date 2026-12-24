import type { Interactions } from "@google/genai";
import { text } from "../../lib/query.ts";
import {
  PRODUCT_FILE_TYPES,
  PUBLIC_SORTS,
  type PublicProductSort,
} from "../product/product.service.ts";
import type { ProductFileType } from "../product/product.model.ts";

/** A search that passed the checks below. Prices are integer paisa, as in the database. */
export type ProductSearch = {
  keyword: string;
  category: string;
  minPricePaisa?: number;
  maxPricePaisa?: number;
  minRating?: number;
  fileType?: ProductFileType;
  sort?: PublicProductSort;
};

// Describes the only function Gemini may ask for. Gemini never runs it: it answers with the
// function name and arguments, and our own code decides what to do with them.
export function searchProductsTool(categorySlugs: string[]): Interactions.Tool {
  return {
    type: "function",
    name: "searchProducts",
    description:
      "Searches the approved digital products of PixelMart. Leave out every parameter the user did not ask for.",
    parameters: {
      type: "object",
      properties: {
        keyword: {
          type: "string",
          description:
            "1 to 4 important English words about the topic, style or technology, for example 'restaurant' or 'react dashboard'. Translate other languages. Keep a product or creator name exactly as written. No prices, file types or filler words.",
        },
        category: {
          type: "string",
          enum: categorySlugs,
          description: "Only when the request clearly fits one category.",
        },
        minPrice: { type: "number", description: "Lowest price in BDT (taka)." },
        maxPrice: { type: "number", description: "Highest price in BDT (taka): the user's budget." },
        minRating: {
          type: "number",
          description:
            "Lowest average rating from 1 to 5. Only when the user names a number of stars. For 'highly rated' or 'best' use sort top-rated instead.",
        },
        fileType: {
          type: "string",
          enum: PRODUCT_FILE_TYPES,
          description: "fig = Figma, psd = Photoshop, pptx = PowerPoint. Only when the user asks for it.",
        },
        sort: { type: "string", enum: PUBLIC_SORTS },
      },
    },
  };
}

// Empty -> undefined; a number in [min, max] -> the number; anything else -> null (invalid).
function readNumber(value: unknown, min: number, max: number) {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : null;
}

// Checks the arguments Gemini sent like any other user input. Returns null when one is wrong: we do
// not search with a filter missing, because that could go over the user's budget.
export function readSearchArguments(
  args: Record<string, unknown>,
  categorySlugs: string[]
): ProductSearch | null {
  const keyword = text(args.keyword).slice(0, 100);
  const category = text(args.category);
  const fileType = text(args.fileType);
  const sort = text(args.sort);
  const minPrice = readNumber(args.minPrice, 0, 10_000_000);
  const maxPrice = readNumber(args.maxPrice, 0, 10_000_000);
  const minRating = readNumber(args.minRating, 0, 5);

  if (minPrice === null || maxPrice === null || minRating === null) return null;
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) return null;
  if (category && !categorySlugs.includes(category)) return null;
  if (fileType && !PRODUCT_FILE_TYPES.includes(fileType as ProductFileType)) return null;
  if (sort && !PUBLIC_SORTS.includes(sort as PublicProductSort)) return null;

  return {
    keyword,
    category,
    minPricePaisa: minPrice === undefined ? undefined : Math.round(minPrice * 100),
    maxPricePaisa: maxPrice === undefined ? undefined : Math.round(maxPrice * 100),
    minRating,
    fileType: (fileType || undefined) as ProductFileType | undefined,
    sort: (sort || undefined) as PublicProductSort | undefined,
  };
}
