// Personal picks: learns what a buyer likes from their purchases and searches, then ranks products.
// Everything happens in MongoDB. Nothing here is ever sent to the AI.
import { categoryCollection } from "../category/category.model.ts";
import { publicProduct } from "../home/home.service.ts";
import { orderCollection } from "../order/order.model.ts";
import { productCollection } from "../product/product.model.ts";
import {
  effectivePrice,
  tastePoints,
  wordPoints,
  type BuyerPreferences,
} from "../product/product.service.ts";
import { searchCollection } from "./search.model.ts";

const MAX_ORDERS = 50;
const MAX_SEARCHES = 20;
const MAX_WORDS = 6;

/** Remembers what a buyer searched for. A problem here must never break the search itself. */
export async function saveSearches(
  buyerId: string,
  searches: { keyword: string; category: string }[]
) {
  const createdAt = new Date();
  const documents = searches
    .filter(({ keyword, category }) => keyword || category)
    .map(({ keyword, category }) => ({
      buyerId,
      keyword: keyword.toLowerCase(),
      category,
      createdAt,
    }));
  if (documents.length === 0) return;
  try {
    await searchCollection.insertMany(documents);
  } catch {
    console.error("Failed to save a search");
  }
}

// The words searched most often; with equal counts the newest come first.
function favouriteWords(keywords: string[]) {
  const counts = new Map<string, number>();
  for (const word of keywords.flatMap((keyword) => keyword.split(/[\s,/]+/)).filter(Boolean)) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_WORDS)
    .map(([word, count]) => ({ word, count }));
}

/** What a buyer likes, or undefined when they have not bought or searched for anything yet. */
export async function getBuyerPreferences(buyerId: string): Promise<BuyerPreferences | undefined> {
  const [orders, searches] = await Promise.all([
    orderCollection
      .find({ buyerId, paymentStatus: "paid" }, { projection: { items: 1 } })
      .sort({ paidAt: -1 })
      .limit(MAX_ORDERS)
      .toArray(),
    searchCollection.find({ buyerId }).sort({ createdAt: -1 }).limit(MAX_SEARCHES).toArray(),
  ]);
  const items = orders.flatMap((order) => order.items);
  if (items.length === 0 && searches.length === 0) return undefined;

  const ownedIds = items.map((item) => item.productId);
  const prices = items.map((item) => item.sellingPricePaisa);
  const [boughtCategoryIds, searchedCategories] = await Promise.all([
    productCollection.distinct("categoryId", { _id: { $in: ownedIds } }),
    categoryCollection.find({ slug: { $in: searches.map((search) => search.category) } }).toArray(),
  ]);
  return {
    ownedIds,
    categoryIds: [...boughtCategoryIds, ...searchedCategories.map((category) => category._id)],
    fileTypes: items.map((item) => item.fileType),
    // Without purchases there is no usual price yet.
    priceRange: prices.length ? [Math.min(...prices), Math.max(...prices)] : undefined,
    words: favouriteWords(searches.map((search) => search.keyword)),
  };
}

/**
 * The best products for this buyer: closest to their searches and purchases first, without products
 * they own. Guests and new buyers get the best rated products (`personal` is false).
 */
export async function getRecommendations(buyerId: string | undefined, limit: number) {
  const preferences = buyerId ? await getBuyerPreferences(buyerId) : undefined;
  const categories = await categoryCollection.find({ isActive: true }).toArray();

  const products = await productCollection
    .aggregate([
      { $match: { status: "approved", _id: { $nin: preferences?.ownedIds ?? [] } } },
      { $set: { effectivePricePaisa: effectivePrice } },
      {
        $set: {
          score: {
            $add: [
              tastePoints(preferences),
              // A word that was searched three times counts three times.
              ...(preferences?.words ?? []).map(({ word, count }) => ({
                $multiply: [wordPoints(word, categories), count],
              })),
            ],
          },
        },
      },
      { $sort: { score: -1, averageRating: -1, totalSales: -1, _id: -1 } },
      { $limit: limit },
      ...publicProduct(),
    ])
    .toArray();
  return { personal: Boolean(preferences), products };
}
