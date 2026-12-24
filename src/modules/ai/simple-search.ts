// The backup for "Ask AI": when Gemini is busy or its daily limit is reached, the important words and
// the budget are read with simple rules, so the search box always works.
import type { ProductSearch } from "./ai.tools.ts";

const fillerWords = new Set(
  (
    "a an and any are at below best bdt can could do find for from get give good have help i in is it less " +
    "like looking max me my need nice of on or please product products recommend search show some something " +
    "suggest taka than that the tk to under up us want we with within would you"
  ).split(" ")
);

/** Reads a message without AI. Returns null when it holds no English words to search for. */
export function readSimpleSearch(message: string): ProductSearch | null {
  // Bangla digits count as normal digits; "1,500" becomes "1500".
  const normal = message
    .toLowerCase()
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))
    .replace(/(\d),(?=\d{3})/g, "$1");

  const budget =
    normal.match(/(?:under|below|within|max|less than|up to)\D{0,8}(\d+)/) ??
    normal.match(/(\d+)\s*(?:টাকার|টাকা)\s*(?:মধ্যে|নিচে|কমে)/);
  const words = (normal.match(/[a-z][a-z0-9.-]*/g) ?? []).filter(
    (word) => word.length > 1 && !fillerWords.has(word)
  );
  if (words.length === 0) return null;

  return {
    keyword: words.slice(0, 6).join(" "),
    category: "",
    maxPricePaisa: budget ? Number(budget[1]) * 100 : undefined,
  };
}
