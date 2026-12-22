import { MongoServerError, ObjectId, type ClientSession, type Filter } from "mongodb";
import { client } from "../../config/db.ts";
import { pageInfo } from "../../lib/query.ts";
import { orderCollection } from "../order/order.model.ts";
import { findPurchaseDate } from "../order/order.service.ts";
import { productCollection, type Product } from "../product/product.model.ts";
import { userCollection, type UserDocument } from "../user/user.model.ts";
import {
  reviewCollection,
  ReviewError,
  type Review,
  type ReviewSort,
  type ReviewStatus,
} from "./review.types.ts";

type Paging = { page: number; limit: number };

// Every sort ends with _id so pages never repeat or skip a review.
const sorts = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  highest: { rating: -1, createdAt: -1, _id: -1 },
  lowest: { rating: 1, createdAt: -1, _id: -1 },
} as const;

/* ---------- Ratings ---------- */

// Average (one decimal), total and the number of 5, 4, 3, 2 and 1 star reviews.
// Only published reviews count.
async function ratingSummary(productId: ObjectId, session?: ClientSession) {
  const groups = await reviewCollection
    .aggregate<{ _id: number; count: number }>(
      [
        { $match: { productId, status: "published" } },
        { $group: { _id: "$rating", count: { $sum: 1 } } },
      ],
      { session }
    )
    .toArray();

  const counts = [5, 4, 3, 2, 1].map(
    (stars) => groups.find((group) => group._id === stars)?.count ?? 0
  );
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  const stars = groups.reduce((sum, group) => sum + group._id * group.count, 0);
  return { average: total === 0 ? 0 : Math.round((stars / total) * 10) / 10, total, counts };
}

// Runs a change to a product's reviews and saves the product's new average and total with it.
// One transaction: the product cards, the rating filter and the reviews can never disagree.
async function changeReviews(
  productId: ObjectId,
  change: (session: ClientSession) => Promise<unknown>
) {
  await client.withSession((session) =>
    session.withTransaction(async () => {
      await change(session);
      const { average, total } = await ratingSummary(productId, session);
      await productCollection.updateOne(
        { _id: productId },
        { $set: { averageRating: average, totalReviews: total } },
        { session }
      );
    })
  );
}

/* ---------- Names and pictures for a page of reviews ---------- */

async function loadProducts(reviews: Review[]) {
  const products = await productCollection
    .find(
      { _id: { $in: reviews.map((review) => review.productId) } },
      { projection: { name: 1, thumbnailUrl: 1, status: 1 } }
    )
    .toArray();
  return new Map(products.map((product) => [product._id.toString(), product]));
}

async function loadReviewers(reviews: Review[]) {
  const ids = [...new Set(reviews.map((review) => review.buyerId))]
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));
  const users = await userCollection
    .find({ _id: { $in: ids } }, { projection: { name: 1, image: 1, email: 1, createdAt: 1 } })
    .toArray();
  return new Map(users.map((user) => [user._id.toString(), user]));
}

function publicReviewer(user: UserDocument | undefined) {
  return { name: user?.name ?? "Deleted account", image: user?.image ?? null };
}

function reviewProduct(review: Review, product: Partial<Product> | undefined) {
  return {
    id: review.productId.toString(),
    name: product?.name ?? "Deleted product",
    thumbnailUrl: product?.thumbnailUrl ?? "",
    /** Only approved products have a public page. */
    isPublic: product?.status === "approved",
  };
}

function reviewBody(review: Review) {
  return {
    id: review._id.toString(),
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
  };
}

/* ---------- Product Details ---------- */

export async function findProductReviews(
  productId: string,
  query: Paging & { rating: number; since?: Date; sort: ReviewSort }
) {
  const _id = new ObjectId(productId);
  const product = await productCollection.findOne(
    { _id, status: "approved" },
    { projection: { _id: 1 } }
  );
  if (!product) throw new ReviewError(404, "Product not found.");

  const filter: Filter<Review> = {
    productId: _id,
    status: "published",
    ...(query.rating ? { rating: query.rating } : {}),
    ...(query.since ? { createdAt: { $gte: query.since } } : {}),
  };
  const [reviews, total, summary] = await Promise.all([
    reviewCollection
      .find(filter)
      .sort(sorts[query.sort])
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    reviewCollection.countDocuments(filter),
    ratingSummary(_id),
  ]);
  const reviewers = await loadReviewers(reviews);

  return {
    reviews: reviews.map((review) => ({
      ...reviewBody(review),
      reviewer: publicReviewer(reviewers.get(review.buyerId)),
    })),
    summary,
    pagination: pageInfo({ page: query.page, limit: query.limit }, total),
  };
}

// Whether this buyer may write a review of this product, and their own review when they have one.
export async function checkEligibility(buyerId: string, productId: string) {
  const _id = new ObjectId(productId);
  const [product, review, purchasedAt] = await Promise.all([
    productCollection.findOne({ _id }, { projection: { sellerId: 1, status: 1 } }),
    reviewCollection.findOne({ buyerId, productId: _id }),
    // Only orders the payment gateway confirmed as paid.
    findPurchaseDate(buyerId, productId),
  ]);
  if (!product) throw new ReviewError(404, "Product not found.");

  let status = 200;
  let message = "";
  if (review?.status === "removed") {
    status = 409;
    message = "An admin removed your review of this product, so you cannot review it again.";
  } else if (review) {
    status = 409;
    message = "You have already reviewed this product.";
  } else if (product.sellerId === buyerId) {
    status = 403;
    message = "You cannot review your own product.";
  } else if (!purchasedAt) {
    status = 403;
    message = "Only buyers who paid for this product can review it.";
  } else if (product.status !== "approved") {
    status = 409;
    message = "This product is not available for reviews right now.";
  }

  return {
    status,
    message,
    review: review && {
      ...reviewBody(review),
      status: review.status,
      moderationReason: review.moderationReason ?? null,
    },
  };
}

/* ---------- Buyer: create, edit, delete ---------- */

export async function createReview(
  buyerId: string,
  input: { productId: string; rating: number; comment: string }
) {
  const eligibility = await checkEligibility(buyerId, input.productId);
  if (eligibility.message) throw new ReviewError(eligibility.status, eligibility.message);

  const now = new Date();
  const review: Review = {
    _id: new ObjectId(),
    productId: new ObjectId(input.productId),
    buyerId,
    rating: input.rating,
    comment: input.comment,
    status: "published",
    createdAt: now,
    updatedAt: now,
  };
  try {
    await changeReviews(review.productId, (session) =>
      reviewCollection.insertOne(review, { session })
    );
  } catch (error) {
    // The unique index catches two submissions racing each other.
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new ReviewError(409, "You have already reviewed this product.");
    }
    throw error;
  }
  return review._id.toString();
}

// The buyer's own published review. Another buyer's review is "not found".
async function findOwnReview(buyerId: string, reviewId: string) {
  const review = await reviewCollection.findOne({ _id: new ObjectId(reviewId), buyerId });
  if (!review) throw new ReviewError(404, "Review not found.");
  if (review.status === "removed") {
    throw new ReviewError(403, "An admin removed this review, so it cannot be changed.");
  }
  return review;
}

const CHANGED_MEANWHILE = "This review was just changed. Refresh and try again.";

export async function updateReview(
  buyerId: string,
  reviewId: string,
  input: { rating: number; comment: string }
) {
  const { _id, productId } = await findOwnReview(buyerId, reviewId);
  await changeReviews(productId, async (session) => {
    // The same conditions again, in case an admin removed the review meanwhile.
    const result = await reviewCollection.updateOne(
      { _id, buyerId, status: "published" },
      { $set: { ...input, updatedAt: new Date() } },
      { session }
    );
    if (result.matchedCount === 0) throw new ReviewError(409, CHANGED_MEANWHILE);
  });
}

export async function deleteReview(buyerId: string, reviewId: string) {
  const { _id, productId } = await findOwnReview(buyerId, reviewId);
  await changeReviews(productId, async (session) => {
    const result = await reviewCollection.deleteOne(
      { _id, buyerId, status: "published" },
      { session }
    );
    if (result.deletedCount === 0) throw new ReviewError(409, CHANGED_MEANWHILE);
  });
}

/* ---------- Buyer: My Reviews ---------- */

export async function findBuyerReviews(
  buyerId: string,
  query: Paging & { status: ReviewStatus; sort: ReviewSort }
) {
  const [reviews, published, removed] = await Promise.all([
    reviewCollection
      .find({ buyerId, status: query.status })
      .sort(sorts[query.sort])
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    reviewCollection.countDocuments({ buyerId, status: "published" }),
    reviewCollection.countDocuments({ buyerId, status: "removed" }),
  ]);
  const products = await loadProducts(reviews);
  const counts = { published, removed };

  return {
    reviews: reviews.map((review) => ({
      ...reviewBody(review),
      product: reviewProduct(review, products.get(review.productId.toString())),
      removed: review.moderatedAt
        ? { reason: review.moderationReason ?? "", at: review.moderatedAt }
        : null,
    })),
    counts,
    pagination: pageInfo({ page: query.page, limit: query.limit }, counts[query.status]),
  };
}

// Approved products the buyer paid for and has not reviewed, the latest purchase first.
export async function findEligibleProducts(buyerId: string, query: Paging) {
  const reviewed = await reviewCollection.distinct("productId", { buyerId });

  const [result] = await orderCollection
    .aggregate<{
      products: { _id: ObjectId; name: string; thumbnailUrl: string; purchasedAt: Date }[];
      total: { count: number }[];
    }>([
      { $match: { buyerId, paymentStatus: "paid" } },
      { $unwind: "$items" },
      { $match: { "items.productId": { $nin: reviewed } } },
      { $group: { _id: "$items.productId", purchasedAt: { $max: "$paidAt" } } },
      { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product" } },
      { $unwind: "$product" },
      { $match: { "product.status": "approved", "product.sellerId": { $ne: buyerId } } },
      {
        $facet: {
          products: [
            { $sort: { purchasedAt: -1, _id: -1 } },
            { $skip: (query.page - 1) * query.limit },
            { $limit: query.limit },
            {
              $project: {
                name: "$product.name",
                thumbnailUrl: "$product.thumbnailUrl",
                purchasedAt: 1,
              },
            },
          ],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray();

  return {
    products: (result?.products ?? []).map(({ _id, ...product }) => ({
      id: _id.toString(),
      ...product,
    })),
    pagination: pageInfo(query, result?.total[0]?.count ?? 0),
  };
}

/* ---------- Seller: feedback on their own products ---------- */

export async function findSellerReviews(
  sellerId: string,
  query: Paging & { productId: string; rating: number; sort: ReviewSort }
) {
  // Only the seller's own products are read, so no other product can be opened below.
  const products = await productCollection
    .find(
      { sellerId, $or: [{ status: { $in: ["approved", "archived"] } }, { totalReviews: { $gt: 0 } }] },
      { projection: { name: 1, thumbnailUrl: 1, status: 1, averageRating: 1, totalReviews: 1 } }
    )
    .sort({ totalReviews: -1, name: 1, _id: 1 })
    .toArray();

  // Without a product in the URL the first one is shown.
  const selected = query.productId
    ? products.find((product) => product._id.toString() === query.productId)
    : products[0];
  if (query.productId && !selected) throw new ReviewError(404, "Product not found.");

  const filter: Filter<Review> = {
    productId: selected?._id ?? { $in: [] },
    status: "published",
    ...(query.rating ? { rating: query.rating } : {}),
  };
  const [reviews, total, summary] = await Promise.all([
    reviewCollection
      .find(filter)
      .sort(sorts[query.sort])
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    reviewCollection.countDocuments(filter),
    selected ? ratingSummary(selected._id) : { average: 0, total: 0, counts: [0, 0, 0, 0, 0] },
  ]);
  const reviewers = await loadReviewers(reviews);

  return {
    products: products.map((product) => ({
      id: product._id.toString(),
      name: product.name,
      thumbnailUrl: product.thumbnailUrl,
      isPublic: product.status === "approved",
      averageRating: product.averageRating,
      totalReviews: product.totalReviews,
    })),
    selectedId: selected?._id.toString() ?? null,
    summary,
    reviews: reviews.map((review) => ({
      ...reviewBody(review),
      reviewer: publicReviewer(reviewers.get(review.buyerId)),
    })),
    pagination: pageInfo({ page: query.page, limit: query.limit }, total),
  };
}

/* ---------- Admin: moderation ---------- */

// Paid products, reviews and removed reviews of each buyer on the page.
async function reviewerStats(buyerIds: string[]) {
  const [purchases, reviews] = await Promise.all([
    orderCollection
      .aggregate<{ _id: string; count: number }>([
        { $match: { buyerId: { $in: buyerIds }, paymentStatus: "paid" } },
        { $group: { _id: "$buyerId", count: { $sum: { $size: "$items" } } } },
      ])
      .toArray(),
    reviewCollection
      .aggregate<{ _id: string; published: number; removed: number }>([
        { $match: { buyerId: { $in: buyerIds } } },
        {
          $group: {
            _id: "$buyerId",
            published: { $sum: { $cond: [{ $eq: ["$status", "published"] }, 1, 0] } },
            removed: { $sum: { $cond: [{ $eq: ["$status", "removed"] }, 1, 0] } },
          },
        },
      ])
      .toArray(),
  ]);

  return (buyerId: string) => {
    const own = reviews.find((row) => row._id === buyerId);
    return {
      purchases: purchases.find((row) => row._id === buyerId)?.count ?? 0,
      reviews: own?.published ?? 0,
      removed: own?.removed ?? 0,
    };
  };
}

export async function findAdminReviews(
  query: Paging & {
    /** Already escaped for a regular expression ("" = no search). */
    search: string;
    status: ReviewStatus;
    rating: number;
    sort: ReviewSort;
  }
) {
  const filter: Filter<Review> = {
    status: query.status,
    ...(query.rating ? { rating: query.rating } : {}),
  };
  if (query.search) {
    // Names live in other collections: find the matching buyers and products first.
    const name = { $regex: query.search, $options: "i" };
    const [users, products] = await Promise.all([
      userCollection.find({ name }, { projection: { _id: 1 } }).limit(500).toArray(),
      productCollection.find({ name }, { projection: { _id: 1 } }).limit(500).toArray(),
    ]);
    filter.$or = [
      { buyerId: { $in: users.map((user) => user._id.toString()) } },
      { productId: { $in: products.map((product) => product._id) } },
    ];
  }

  const [reviews, total, published, removed] = await Promise.all([
    reviewCollection
      .find(filter)
      .sort(sorts[query.sort])
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    reviewCollection.countDocuments(filter),
    reviewCollection.countDocuments({ status: "published" }),
    reviewCollection.countDocuments({ status: "removed" }),
  ]);
  const [products, reviewers, statsOf] = await Promise.all([
    loadProducts(reviews),
    loadReviewers(reviews),
    reviewerStats([...new Set(reviews.map((review) => review.buyerId))]),
  ]);

  return {
    reviews: reviews.map((review) => {
      const reviewer = reviewers.get(review.buyerId);
      return {
        ...reviewBody(review),
        product: reviewProduct(review, products.get(review.productId.toString())),
        reviewer: {
          ...publicReviewer(reviewer),
          email: reviewer?.email ?? "",
          joinedAt: reviewer?.createdAt ?? null,
          ...statsOf(review.buyerId),
        },
        removed: review.moderatedAt
          ? { reason: review.moderationReason ?? "", at: review.moderatedAt }
          : null,
      };
    }),
    /** The tabs: every review, whatever the filters. */
    counts: { published, removed },
    pagination: pageInfo({ page: query.page, limit: query.limit }, total),
  };
}

// Hides a review everywhere. The record stays, with the reason, the admin and the date.
export async function removeReview(adminId: string, reviewId: string, moderationReason: string) {
  const _id = new ObjectId(reviewId);
  const review = await reviewCollection.findOne({ _id }, { projection: { productId: 1 } });
  if (!review) throw new ReviewError(404, "Review not found.");

  await changeReviews(review.productId, async (session) => {
    const now = new Date();
    const result = await reviewCollection.updateOne(
      { _id, status: "published" },
      {
        $set: {
          status: "removed",
          moderationReason,
          moderatedBy: adminId,
          moderatedAt: now,
          updatedAt: now,
        },
      },
      { session }
    );
    if (result.matchedCount === 0) {
      throw new ReviewError(409, "This review was already removed or deleted.");
    }
  });
}
