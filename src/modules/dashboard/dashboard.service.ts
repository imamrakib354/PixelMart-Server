// The figures of the three dashboards. MongoDB does the counting and adding inside aggregation
// pipelines; JavaScript only starts them together and fills in the months without records.
// Every pipeline is explained in docs/dashboard-aggregation.md.
import { ObjectId } from "mongodb";
import { orderCollection } from "../order/order.model.ts";
import { productCollection, type ProductStatus } from "../product/product.model.ts";
import { reviewCollection } from "../review/review.types.ts";
import { findEligibleProducts } from "../review/review.service.ts";
import { sellerApplicationCollection } from "../seller/seller.model.ts";
import { soldItems, totalsOf } from "../seller/seller.sales.ts";
import { userCollection } from "../user/user.model.ts";
import type {
  BestSeller,
  CategoryCount,
  ChartPeriod,
  LibraryProduct,
  MonthCount,
  MonthlyRevenue,
  MonthlySales,
  MonthlyUsers,
} from "./dashboard.types.ts";

const TIME_ZONE = "Asia/Dhaka";
const DHAKA_OFFSET = 6 * 60 * 60 * 1000;

// "2026-12" for a date field, in Bangladesh time. Used as the _id of the monthly $group stages.
const monthOf = (field: string) => ({
  $dateToString: { format: "%Y-%m", date: field, timezone: TIME_ZONE },
});

// The last 3, 6 or 12 calendar months, this month included.
function chartPeriod(count: MonthCount): ChartPeriod {
  const now = new Date(Date.now() + DHAKA_OFFSET);
  // The first moment of a month in Bangladesh, some months before this one.
  const monthStart = (monthsAgo: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 1) - DHAKA_OFFSET);

  const months: string[] = [];
  for (let ago = count - 1; ago >= 0; ago--) {
    months.push(new Date(monthStart(ago).getTime() + DHAKA_OFFSET).toISOString().slice(0, 7));
  }
  return { months, start: monthStart(count - 1), previousStart: monthStart(count * 2 - 1) };
}

// MongoDB only returns months that have records. This adds the others with zeros, oldest first.
function fillMonths<T extends { month: string }>(months: string[], rows: T[], empty: Omit<T, "month">) {
  return months.map(
    (month) => rows.find((row) => row.month === month) ?? ({ month, ...empty } as T)
  );
}

/* ---------- Admin ---------- */

export async function getAdminDashboard(monthCount: MonthCount) {
  const period = chartPeriod(monthCount);

  // The pipelines do not need each other, so they run at the same time.
  const [
    users,
    totalOrders,
    allTime,
    previous,
    monthlyRevenue,
    monthlyUsers,
    previousUsers,
    categories,
    pendingProducts,
    pendingApplications,
    waitingProducts,
    waitingApplications,
  ] = await Promise.all([
    countUsersByRole(),
    // Every order, whatever happened to its payment.
    orderCollection.countDocuments({}),
    paidRevenue(),
    paidRevenue(period.previousStart, period.start),
    revenueByMonth(period.start),
    usersByMonth(period.start),
    userCollection.countDocuments({
      createdAt: { $gte: period.previousStart, $lt: period.start },
    }),
    productsByCategory(),
    productCollection.countDocuments({ status: "pending" }),
    sellerApplicationCollection.countDocuments({ status: "pending" }),
    longestWaitingProducts(),
    sellerApplicationCollection
      .find({ status: "pending" }, { projection: { storeName: 1, applicantName: 1, createdAt: 1 } })
      .sort({ createdAt: 1 })
      .limit(4)
      .toArray(),
  ]);

  return {
    stats: {
      users,
      totalProducts: categories.reduce((sum, category) => sum + category.count, 0),
      totalOrders,
      paidOrders: allTime.orders,
      revenuePaisa: allTime.revenuePaisa,
      pending: { products: pendingProducts, applications: pendingApplications },
    },
    monthCount,
    sales: {
      monthly: fillMonths<MonthlyRevenue>(period.months, monthlyRevenue, {
        revenuePaisa: 0,
        orders: 0,
      }),
      previous,
    },
    registrations: {
      monthly: fillMonths<MonthlyUsers>(period.months, monthlyUsers, {
        buyers: 0,
        sellers: 0,
        admins: 0,
      }),
      previous: previousUsers,
    },
    categories,
    queue: {
      products: waitingProducts,
      applications: waitingApplications.map(({ _id, ...application }) => ({
        id: _id.toString(),
        ...application,
      })),
    },
  };
}

// Adds 1 for each user whose role is `role`. A user without a role yet counts as a buyer.
const countRole = (role: string) => ({
  $sum: { $cond: [{ $eq: [{ $ifNull: ["$role", "buyer"] }, role] }, 1, 0] },
});

async function countUsersByRole() {
  const [users] = await userCollection
    .aggregate<{ total: number; buyers: number; sellers: number; admins: number }>([
      // _id: null puts every user in one group.
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          buyers: countRole("buyer"),
          sellers: countRole("seller"),
          admins: countRole("admin"),
        },
      },
      { $project: { _id: 0 } },
    ])
    .toArray();
  return users ?? { total: 0, buyers: 0, sellers: 0, admins: 0 };
}

// Revenue and number of paid orders, for all time or between two moments. It reads orders, not
// payments: an order is one record however often the buyer tried to pay, so nothing counts twice.
async function paidRevenue(from?: Date, before?: Date) {
  const [totals] = await orderCollection
    .aggregate<{ revenuePaisa: number; orders: number }>([
      {
        $match: {
          paymentStatus: "paid",
          ...(from && before ? { paidAt: { $gte: from, $lt: before } } : {}),
        },
      },
      { $group: { _id: null, revenuePaisa: { $sum: "$totalPaisa" }, orders: { $sum: 1 } } },
      { $project: { _id: 0 } },
    ])
    .toArray();
  return totals ?? { revenuePaisa: 0, orders: 0 };
}

function revenueByMonth(from: Date) {
  return orderCollection
    .aggregate<MonthlyRevenue>([
      { $match: { paymentStatus: "paid", paidAt: { $gte: from } } },
      {
        $group: {
          _id: monthOf("$paidAt"),
          revenuePaisa: { $sum: "$totalPaisa" },
          orders: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, month: "$_id", revenuePaisa: 1, orders: 1 } },
    ])
    .toArray();
}

function usersByMonth(from: Date) {
  return userCollection
    .aggregate<MonthlyUsers>([
      { $match: { createdAt: { $gte: from } } },
      {
        $group: {
          _id: monthOf("$createdAt"),
          buyers: countRole("buyer"),
          sellers: countRole("seller"),
          admins: countRole("admin"),
        },
      },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, month: "$_id", buyers: 1, sellers: 1, admins: 1 } },
    ])
    .toArray();
}

function productsByCategory() {
  return productCollection
    .aggregate<CategoryCount>([
      // Group first: the $lookup then runs once per category instead of once per product.
      { $group: { _id: "$categoryId", count: { $sum: 1 } } },
      { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "category" } },
      // $lookup returns an array; this turns it into one object (and keeps a missing category).
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          id: { $toString: "$_id" },
          name: { $ifNull: ["$category.name", "Other"] },
          slug: { $ifNull: ["$category.slug", ""] },
          count: 1,
        },
      },
      { $sort: { count: -1, name: 1 } },
    ])
    .toArray();
}

// The pending products that have waited longest, with their category and seller.
function longestWaitingProducts() {
  return productCollection
    .aggregate<{
      id: string;
      name: string;
      thumbnailUrl: string;
      categoryName: string;
      sellerName: string;
      createdAt: Date;
    }>([
      { $match: { status: "pending" } },
      { $sort: { createdAt: 1 } },
      // Limit before the lookups, so only these four products are joined.
      { $limit: 4 },
      { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "category" } },
      // sellerId is text and user._id is an ObjectId, so it is converted before the join.
      { $set: { sellerObjectId: { $toObjectId: "$sellerId" } } },
      { $lookup: { from: "user", localField: "sellerObjectId", foreignField: "_id", as: "seller" } },
      {
        $project: {
          _id: 0,
          id: { $toString: "$_id" },
          name: 1,
          thumbnailUrl: 1,
          createdAt: 1,
          categoryName: { $ifNull: [{ $first: "$category.name" }, "Other"] },
          sellerName: { $ifNull: [{ $first: "$seller.name" }, "Removed account"] },
        },
      },
    ])
    .toArray();
}

/* ---------- Seller ---------- */

// Null when `productId` is not one of this seller's products.
export async function getSellerDashboard(
  sellerId: string,
  monthCount: MonthCount,
  productId: string
) {
  const selected = productId ? await findOwnProduct(sellerId, productId) : null;
  if (productId && !selected) return null;

  const period = chartPeriod(monthCount);
  const beforeThisPeriod = { from: period.previousStart, to: new Date(period.start.getTime() - 1) };

  const [products, totals, previous, monthly, rating, bestSellers, productOptions] =
    await Promise.all([
      countProductsByStatus(sellerId),
      // The same calculation as the Sales and Earnings pages: paid orders, the seller's own items,
      // and the 90% that was saved in the order on the day of the purchase.
      totalsOf(soldItems(sellerId, {}, productId)),
      totalsOf(soldItems(sellerId, beforeThisPeriod, productId)),
      salesByMonth(sellerId, period.start, productId),
      averageRating(sellerId, productId),
      findBestSellers(sellerId),
      // For the product dropdown.
      productCollection
        .find({ sellerId, status: { $in: ["approved", "archived"] } }, { projection: { name: 1 } })
        .sort({ name: 1 })
        .toArray(),
    ]);

  return {
    products,
    monthCount,
    /** The whole store, or the selected product. */
    performance: {
      units: totals.items,
      earningsPaisa: totals.earningsPaisa,
      rating,
      monthly: fillMonths<MonthlySales>(period.months, monthly, { units: 0, earningsPaisa: 0 }),
      previous: { units: previous.items, earningsPaisa: previous.earningsPaisa },
    },
    selected: selected && {
      id: selected._id.toString(),
      name: selected.name,
      thumbnailUrl: selected.thumbnailUrl,
      status: selected.status,
    },
    bestSellers,
    productOptions: productOptions.map(({ _id, name }) => ({ id: _id.toString(), name })),
  };
}

// The seller id is part of the search, so another seller's product is simply not found.
function findOwnProduct(sellerId: string, productId: string) {
  return productCollection.findOne(
    { _id: new ObjectId(productId), sellerId },
    { projection: { name: 1, thumbnailUrl: 1, status: 1 } }
  );
}

async function countProductsByStatus(sellerId: string) {
  const groups = await productCollection
    .aggregate<{ _id: ProductStatus; count: number }>([
      { $match: { sellerId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ])
    .toArray();

  const counts = { total: 0, approved: 0, pending: 0, rejected: 0, archived: 0 };
  for (const { _id, count } of groups) {
    counts[_id] = count;
    counts.total += count;
  }
  return counts;
}

function salesByMonth(sellerId: string, from: Date, productId: string) {
  return orderCollection
    .aggregate<MonthlySales>([
      // $match paid orders, $unwind their items, keep this seller's items.
      ...soldItems(sellerId, { from }, productId),
      {
        $group: {
          _id: monthOf("$paidAt"),
          units: { $sum: "$quantity" },
          earningsPaisa: { $sum: "$earningsPaisa" },
        },
      },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, month: "$_id", units: 1, earningsPaisa: 1 } },
    ])
    .toArray();
}

// The average of every published review of the seller's products (or of one product). Reviews have
// no seller id, so the pipeline starts at the seller's products and joins their reviews.
async function averageRating(sellerId: string, productId: string) {
  const [rating] = await productCollection
    .aggregate<{ average: number; count: number }>([
      { $match: { sellerId, ...(productId ? { _id: new ObjectId(productId) } : {}) } },
      {
        $lookup: {
          from: "reviews",
          localField: "_id",
          foreignField: "productId",
          // Reviews removed by an admin do not count.
          pipeline: [{ $match: { status: "published" } }, { $project: { rating: 1 } }],
          as: "review",
        },
      },
      // One document per review. Products without reviews disappear here.
      { $unwind: "$review" },
      { $group: { _id: null, average: { $avg: "$review.rating" }, count: { $sum: 1 } } },
      { $project: { _id: 0, average: { $round: ["$average", 1] }, count: 1 } },
    ])
    .toArray();
  return rating ?? { average: 0, count: 0 };
}

function findBestSellers(sellerId: string) {
  return orderCollection
    .aggregate<BestSeller>([
      ...soldItems(sellerId),
      {
        $group: {
          _id: "$productId",
          units: { $sum: "$quantity" },
          earningsPaisa: { $sum: "$earningsPaisa" },
        },
      },
      { $sort: { units: -1, earningsPaisa: -1, _id: 1 } },
      { $limit: 6 },
      // soldItems returns the product id as text; the join needs an ObjectId.
      { $set: { productObjectId: { $toObjectId: "$_id" } } },
      // The current name, picture and rating of only these six products.
      { $lookup: { from: "products", localField: "productObjectId", foreignField: "_id", as: "product" } },
      { $unwind: "$product" },
      {
        $project: {
          _id: 0,
          id: "$_id",
          name: "$product.name",
          thumbnailUrl: "$product.thumbnailUrl",
          units: 1,
          earningsPaisa: 1,
          averageRating: "$product.averageRating",
          totalReviews: "$product.totalReviews",
        },
      },
    ])
    .toArray();
}

/* ---------- Buyer ---------- */

export async function getBuyerDashboard(buyerId: string) {
  const [spending, library, publishedReviews, recentPurchases, awaitingReview] = await Promise.all([
    buyerSpending(buyerId),
    buyerLibrary(buyerId),
    reviewCollection.countDocuments({ buyerId, status: "published" }),
    orderCollection
      .find(
        { buyerId, paymentStatus: "paid" },
        { projection: { "items.productId": 1, "items.name": 1, "items.thumbnailUrl": 1, totalPaisa: 1, paidAt: 1 } }
      )
      .sort({ paidAt: -1 })
      .limit(5)
      .toArray(),
    // The same rule as My Reviews: bought, approved and not reviewed yet.
    findEligibleProducts(buyerId, { page: 1, limit: 3 }),
  ]);

  return {
    stats: { ...spending, downloadable: library.total, publishedReviews },
    recentDownloads: library.recent,
    notDownloaded: library.waiting,
    recentPurchases: recentPurchases.map((order) => ({
      id: order._id.toString(),
      paidAt: order.paidAt,
      totalPaisa: order.totalPaisa,
      items: order.items.map((item) => ({
        productId: item.productId.toString(),
        name: item.name,
        thumbnailUrl: item.thumbnailUrl,
      })),
    })),
    awaitingReview: {
      products: awaitingReview.products,
      total: awaitingReview.pagination.total,
    },
  };
}

async function buyerSpending(buyerId: string) {
  const [totals] = await orderCollection
    .aggregate<{ purchases: number; spentPaisa: number }>([
      { $match: { buyerId, paymentStatus: "paid" } },
      { $group: { _id: null, purchases: { $sum: 1 }, spentPaisa: { $sum: "$totalPaisa" } } },
      { $project: { _id: 0 } },
    ])
    .toArray();
  return totals ?? { purchases: 0, spentPaisa: 0 };
}

// The products the buyer owns: how many, the last downloaded ones and those never downloaded.
async function buyerLibrary(buyerId: string) {
  const [library] = await orderCollection
    .aggregate<{
      total: { count: number }[];
      recent: LibraryProduct[];
      waiting: LibraryProduct[];
    }>([
      { $match: { buyerId, paymentStatus: "paid" } },
      { $unwind: "$items" },
      // One group per product, so a product can never be counted twice.
      { $group: { _id: "$items.productId", purchasedAt: { $max: "$paidAt" } } },
      { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product" } },
      { $unwind: "$product" },
      {
        $lookup: {
          from: "downloads",
          localField: "_id",
          foreignField: "productId",
          pipeline: [{ $match: { buyerId } }],
          as: "download",
        },
      },
      // Only these fields leave the database. The private storageKey is not one of them.
      {
        $project: {
          _id: 0,
          id: { $toString: "$_id" },
          name: "$product.name",
          thumbnailUrl: "$product.thumbnailUrl",
          fileType: "$product.fileType",
          fileSize: "$product.fileSize",
          purchasedAt: 1,
          lastAccessedAt: { $ifNull: [{ $first: "$download.lastAccessedAt" }, null] },
        },
      },
      // $facet answers three questions about the same list without reading it three times.
      {
        $facet: {
          total: [{ $count: "count" }],
          recent: [
            { $match: { lastAccessedAt: { $ne: null } } },
            { $sort: { lastAccessedAt: -1 } },
            { $limit: 6 },
          ],
          waiting: [
            { $match: { lastAccessedAt: null } },
            { $sort: { purchasedAt: -1, id: 1 } },
            { $limit: 6 },
          ],
        },
      },
    ])
    .toArray();

  return {
    total: library?.total[0]?.count ?? 0,
    recent: library?.recent ?? [],
    waiting: library?.waiting ?? [],
  };
}
