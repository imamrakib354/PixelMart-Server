// The five homepage sections, one aggregation pipeline each. MongoDB does the ranking, counting and
// joining, so the website only has to show the result.
import type { Document } from "mongodb";
import { orderCollection } from "../order/order.model.ts";
import { productCollection } from "../product/product.model.ts";

// Best average rating first. Equal ratings: the product bought more times wins (totalSales counts
// paid purchases, not money). _id only keeps the order the same on every request.
const BEST_RATED = { averageRating: -1, totalSales: -1, _id: -1 } as const;

// The last stages of every product list: join the category and seller, then keep public fields only
// (never storageKey, the file name or the seller's id). Used after $limit, so few products are joined.
export function publicProduct(extraFields: Document = {}): Document[] {
  return [
    { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "categoryDoc" } },
    // sellerId is text and user._id is an ObjectId, so it is converted before the join.
    { $set: { sellerObjectId: { $toObjectId: "$sellerId" } } },
    { $lookup: { from: "user", localField: "sellerObjectId", foreignField: "_id", as: "sellerDoc" } },
    {
      $project: {
        _id: 0,
        id: { $toString: "$_id" },
        name: 1,
        shortDescription: 1,
        thumbnailUrl: 1,
        previewImages: 1,
        category: {
          name: { $ifNull: [{ $first: "$categoryDoc.name" }, "Uncategorised"] },
          slug: { $ifNull: [{ $first: "$categoryDoc.slug" }, ""] },
        },
        seller: {
          name: { $ifNull: [{ $first: "$sellerDoc.name" }, "PixelMart seller"] },
          image: { $ifNull: [{ $first: "$sellerDoc.image" }, null] },
        },
        pricePaisa: 1,
        // Only a real discount is returned; otherwise null.
        discountPricePaisa: {
          $cond: [
            {
              $and: [
                { $gt: ["$discountPricePaisa", 0] },
                { $lt: ["$discountPricePaisa", "$pricePaisa"] },
              ],
            },
            "$discountPricePaisa",
            null,
          ],
        },
        fileType: 1,
        fileSize: 1,
        totalSales: 1,
        averageRating: 1,
        totalReviews: 1,
        createdAt: 1,
        ...extraFields,
      },
    },
  ];
}

// 1. Featured: the six best rated products.
function featuredProducts() {
  return productCollection
    .aggregate([
      { $match: { status: "approved" } },
      { $sort: BEST_RATED },
      { $limit: 6 },
      ...publicProduct(),
    ])
    .toArray();
}

// 2. Trending: the five products bought most often this month (Bangladesh time).
function trendingProducts() {
  return orderCollection
    .aggregate([
      {
        $match: {
          paymentStatus: "paid",
          $expr: {
            $gte: ["$paidAt", { $dateTrunc: { date: "$$NOW", unit: "month", timezone: "Asia/Dhaka" } }],
          },
        },
      },
      // One document per bought product, then one group per product with its number of purchases.
      { $unwind: "$items" },
      { $group: { _id: "$items.productId", monthSales: { $sum: 1 } } },
      {
        $lookup: {
          from: "products",
          localField: "_id",
          foreignField: "_id",
          pipeline: [{ $match: { status: "approved" } }],
          as: "product",
        },
      },
      // Products that are no longer public disappear here.
      { $unwind: "$product" },
      { $replaceWith: { $mergeObjects: ["$product", { monthSales: "$monthSales" }] } },
      { $sort: { monthSales: -1, totalSales: -1, _id: -1 } },
      { $limit: 5 },
      ...publicProduct({ monthSales: 1 }),
    ])
    .toArray();
}

// 3. Recently added: the five newest products.
function recentProducts() {
  return productCollection
    .aggregate([
      { $match: { status: "approved" } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: 5 },
      ...publicProduct(),
    ])
    .toArray();
}

// 4. Reviews: the four best rated products, each with one review: its highest rated, most recent one.
function bestReviews() {
  return productCollection
    .aggregate([
      { $match: { status: "approved", totalReviews: { $gt: 0 } } },
      { $sort: BEST_RATED },
      { $limit: 4 },
      {
        $lookup: {
          from: "reviews",
          localField: "_id",
          foreignField: "productId",
          // Reviews removed by an admin are never shown.
          pipeline: [
            { $match: { status: "published" } },
            { $sort: { rating: -1, createdAt: -1 } },
            { $limit: 1 },
          ],
          as: "reviewDoc",
        },
      },
      { $unwind: "$reviewDoc" },
      { $set: { buyerObjectId: { $toObjectId: "$reviewDoc.buyerId" } } },
      { $lookup: { from: "user", localField: "buyerObjectId", foreignField: "_id", as: "buyerDoc" } },
      ...publicProduct({
        review: {
          id: { $toString: "$reviewDoc._id" },
          rating: "$reviewDoc.rating",
          comment: "$reviewDoc.comment",
          createdAt: "$reviewDoc.createdAt",
          reviewer: {
            name: { $ifNull: [{ $first: "$buyerDoc.name" }, "Deleted account"] },
            image: { $ifNull: [{ $first: "$buyerDoc.image" }, null] },
          },
        },
      }),
    ])
    .toArray();
}

// 5. Creators: the four sellers whose products were bought most often.
function topCreators() {
  return productCollection
    .aggregate([
      { $match: { status: "approved" } },
      // Sorted first, so each creator's products are collected best selling first.
      { $sort: { totalSales: -1, _id: -1 } },
      {
        $group: {
          _id: "$sellerId",
          productCount: { $sum: 1 },
          totalSales: { $sum: "$totalSales" },
          totalReviews: { $sum: "$totalReviews" },
          stars: { $sum: { $multiply: ["$averageRating", "$totalReviews"] } },
          categoryIds: { $addToSet: "$categoryId" },
          products: {
            $push: {
              id: { $toString: "$_id" },
              name: "$name",
              thumbnailUrl: "$thumbnailUrl",
              fileType: "$fileType",
            },
          },
        },
      },
      { $set: { sellerObjectId: { $toObjectId: "$_id" } } },
      { $lookup: { from: "user", localField: "sellerObjectId", foreignField: "_id", as: "seller" } },
      { $unwind: "$seller" },
      // A blocked seller is not featured.
      { $match: { "seller.banned": { $ne: true } } },
      { $sort: { totalSales: -1, productCount: -1, _id: 1 } },
      { $limit: 4 },
      { $lookup: { from: "categories", localField: "categoryIds", foreignField: "_id", as: "categories" } },
      {
        $project: {
          _id: 0,
          id: "$_id",
          name: "$seller.name",
          image: { $ifNull: ["$seller.image", null] },
          productCount: 1,
          totalSales: 1,
          // The average of all their reviews, or null when there are none.
          rating: {
            $cond: [{ $gt: ["$totalReviews", 0] }, { $divide: ["$stars", "$totalReviews"] }, null],
          },
          categories: "$categories.name",
          products: { $slice: ["$products", 3] },
        },
      },
    ])
    .toArray();
}

// GET /home: the pipelines do not need each other, so they run at the same time.
export async function getHome() {
  const [featured, trending, recent, reviewed, creators] = await Promise.all([
    featuredProducts(),
    trendingProducts(),
    recentProducts(),
    bestReviews(),
    topCreators(),
  ]);
  return { featured, trending, recent, reviewed, creators };
}
