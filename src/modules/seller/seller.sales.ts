// The seller's sales and earnings, read from paid orders. Nothing is stored or paid out here.
// Each order item keeps the price, commission and earnings of the day it was bought, so changing a
// product later does not change these figures.
import { ObjectId, type Document } from "mongodb";
import { dateFilter, pageInfo, type DateRange } from "../../lib/query.ts";
import { orderCollection } from "../order/order.model.ts";

export const SALE_SORTS = ["newest", "oldest", "gross-desc"] as const;

const TIME_ZONE = "Asia/Dhaka";

type Sale = {
  orderId: string;
  productId: string;
  name: string;
  thumbnailUrl: string;
  fileType: string;
  paidAt: Date;
  quantity: number;
  grossPaisa: number;
  commissionPaisa: number;
  earningsPaisa: number;
};

type Totals = {
  items: number;
  grossPaisa: number;
  commissionPaisa: number;
  earningsPaisa: number;
};

const NO_SALES: Totals = { items: 0, grossPaisa: 0, commissionPaisa: 0, earningsPaisa: 0 };

// One row per item this seller sold in a paid order. Another seller's items in the same order,
// and the order's total, never leave this pipeline.
export function soldItems(
  sellerId: string,
  range: DateRange = {},
  /** Only this product ("" = all of them). */
  productId = ""
): Document[] {
  const paidAt = dateFilter(range);
  return [
    {
      $match: {
        "items.sellerId": sellerId,
        paymentStatus: "paid",
        ...(paidAt ? { paidAt } : {}),
      },
    },
    { $unwind: "$items" },
    {
      $match: {
        "items.sellerId": sellerId,
        ...(productId ? { "items.productId": new ObjectId(productId) } : {}),
      },
    },
    {
      $project: {
        _id: 0,
        orderId: { $toString: "$_id" },
        productId: { $toString: "$items.productId" },
        name: "$items.name",
        thumbnailUrl: "$items.thumbnailUrl",
        fileType: "$items.fileType",
        paidAt: 1,
        quantity: "$items.quantity",
        // The stored amounts are already for the whole line, so they are not multiplied again.
        grossPaisa: "$items.sellingPricePaisa",
        commissionPaisa: "$items.commissionPaisa",
        earningsPaisa: "$items.earningsPaisa",
      },
    },
  ];
}

// Adds up sold items, either all together (_id: null) or per group.
function sumBy(id: unknown): Document {
  return {
    $group: {
      _id: id,
      items: { $sum: "$quantity" },
      grossPaisa: { $sum: "$grossPaisa" },
      commissionPaisa: { $sum: "$commissionPaisa" },
      earningsPaisa: { $sum: "$earningsPaisa" },
    },
  };
}

export async function totalsOf(pipeline: Document[]): Promise<Totals> {
  const [totals] = await orderCollection
    .aggregate<Totals>([...pipeline, sumBy(null), { $project: { _id: 0 } }])
    .toArray();
  return totals ?? NO_SALES;
}

// "2026-12" for a date, in Bangladesh time.
const monthOf = { $dateToString: { format: "%Y-%m", date: "$paidAt", timezone: TIME_ZONE } };

// The calendar month before the month that starts at `from`.
function monthBefore(from: Date): DateRange {
  const local = new Date(from.getTime() + 6 * 60 * 60 * 1000);
  const previous = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1));
  const firstOfMonth = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1));
  return {
    from: new Date(previous.getTime() - 6 * 60 * 60 * 1000),
    to: new Date(firstOfMonth.getTime() - 6 * 60 * 60 * 1000 - 1),
  };
}

export type SalesQuery = DateRange & {
  /** Already escaped for a regular expression ("" = no search). */
  search: string;
  productId: string;
  sort: (typeof SALE_SORTS)[number] | "";
  page: number;
  limit: number;
};

// GET /seller/sales. The summary, chart and top products describe the chosen period; search,
// product and sort only change the table (and its totals).
export async function findSales(sellerId: string, query: SalesQuery) {
  const range = { from: query.from, to: query.to };
  const period = soldItems(sellerId, range);

  const table: Document[] = [...period];
  if (query.productId) table.push({ $match: { productId: query.productId } });
  if (query.search) {
    const match = { $regex: query.search, $options: "i" };
    table.push({ $match: { $or: [{ orderId: match }, { name: match }] } });
  }

  const sort: Record<string, 1 | -1> =
    query.sort === "oldest"
      ? { paidAt: 1, orderId: 1, productId: 1 }
      : query.sort === "gross-desc"
        ? { grossPaisa: -1, paidAt: -1, orderId: -1, productId: 1 }
        : { paidAt: -1, orderId: -1, productId: 1 };

  const [rows, totals, summary, previous, daily, products, soldProducts, months] =
    await Promise.all([
      orderCollection
        .aggregate<Sale>([
          ...table,
          { $sort: sort },
          { $skip: (query.page - 1) * query.limit },
          { $limit: query.limit },
        ])
        .toArray(),
      // Counts rows (one per sold item), so it matches the pagination.
      totalsOf(table),
      totalsOf(period),
      query.from ? totalsOf(soldItems(sellerId, monthBefore(query.from))) : null,
      orderCollection
        .aggregate<{ day: string; grossPaisa: number }>([
          ...period,
          {
            $group: {
              _id: {
                $dateToString: { format: "%Y-%m-%d", date: "$paidAt", timezone: TIME_ZONE },
              },
              grossPaisa: { $sum: "$grossPaisa" },
            },
          },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, day: "$_id", grossPaisa: 1 } },
        ])
        .toArray(),
      orderCollection
        .aggregate<{ productId: string; name: string; thumbnailUrl: string } & Totals>([
          ...period,
          { $sort: { paidAt: 1 } },
          {
            $group: {
              _id: "$productId",
              name: { $last: "$name" },
              thumbnailUrl: { $last: "$thumbnailUrl" },
              items: { $sum: "$quantity" },
              grossPaisa: { $sum: "$grossPaisa" },
            },
          },
          { $sort: { grossPaisa: -1, _id: 1 } },
          { $project: { _id: 0, productId: "$_id", name: 1, thumbnailUrl: 1, items: 1, grossPaisa: 1 } },
        ])
        .toArray(),
      // For the product filter and the month picker: every sale, whatever the chosen period.
      orderCollection
        .aggregate<{ id: string; name: string }>([
          ...soldItems(sellerId),
          { $sort: { paidAt: 1 } },
          { $group: { _id: "$productId", name: { $last: "$name" } } },
          { $sort: { name: 1 } },
          { $project: { _id: 0, id: "$_id", name: 1 } },
        ])
        .toArray(),
      orderCollection
        .aggregate<{ month: string }>([
          ...soldItems(sellerId),
          { $group: { _id: monthOf } },
          { $sort: { _id: -1 } },
          { $project: { _id: 0, month: "$_id" } },
        ])
        .toArray(),
    ]);

  return {
    items: rows,
    totals,
    summary,
    previous: previous && { items: previous.items, grossPaisa: previous.grossPaisa },
    daily,
    products,
    soldProducts,
    months: months.map((entry) => entry.month),
    pagination: pageInfo({ page: query.page, limit: query.limit }, totals.items),
  };
}

export type EarningsQuery = DateRange & { year: number; page: number; limit: number };

// GET /seller/earnings: one year's monthly statements and the history of one month.
export async function findEarnings(sellerId: string, query: EarningsQuery) {
  const [months, allTime] = await Promise.all([
    orderCollection
      .aggregate<{ month: string } & Totals>([
        ...soldItems(sellerId),
        sumBy(monthOf),
        { $sort: { _id: -1 } },
        {
          $project: {
            _id: 0,
            month: "$_id",
            items: 1,
            grossPaisa: 1,
            commissionPaisa: 1,
            earningsPaisa: 1,
          },
        },
      ])
      .toArray(),
    totalsOf(soldItems(sellerId)),
  ]);

  // Asked year, else the year of the newest sale, else this year.
  const thisYear = new Date(Date.now() + 6 * 60 * 60 * 1000).getUTCFullYear();
  const year = query.year || Number(months[0]?.month.slice(0, 4)) || thisYear;
  const statements = months.filter((entry) => entry.month.startsWith(`${year}-`));
  const totals = statements.reduce<Totals>(
    (sum, entry) => ({
      items: sum.items + entry.items,
      grossPaisa: sum.grossPaisa + entry.grossPaisa,
      commissionPaisa: sum.commissionPaisa + entry.commissionPaisa,
      earningsPaisa: sum.earningsPaisa + entry.earningsPaisa,
    }),
    NO_SALES
  );

  // The chosen month (from ?from=), or the newest month of the year.
  const asked = query.from
    ? new Date(query.from.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 7)
    : "";
  const selected =
    statements.find((entry) => entry.month === asked)?.month ?? statements[0]?.month ?? null;

  let history: Sale[] = [];
  let historyTotal = 0;
  if (selected) {
    const [start, end] = monthRange(selected);
    const month = soldItems(sellerId, { from: start, to: end });
    [history, { items: historyTotal }] = await Promise.all([
      orderCollection
        .aggregate<Sale>([
          ...month,
          { $sort: { paidAt: -1, orderId: -1, productId: 1 } },
          { $skip: (query.page - 1) * query.limit },
          { $limit: query.limit },
        ])
        .toArray(),
      totalsOf(month),
    ]);
  }

  const years = [...new Set([...months.map((entry) => Number(entry.month.slice(0, 4))), year])];

  return {
    year,
    years: years.sort((a, b) => b - a),
    totals,
    allTime,
    statements,
    selected,
    history,
    pagination: pageInfo({ page: query.page, limit: query.limit }, historyTotal),
  };
}

// First and last moment of a "2026-12" month in Bangladesh time.
function monthRange(month: string): [Date, Date] {
  const [year, number] = month.split("-").map(Number);
  const offset = 6 * 60 * 60 * 1000;
  return [
    new Date(Date.UTC(year!, number! - 1, 1) - offset),
    new Date(Date.UTC(year!, number!, 1) - offset - 1),
  ];
}
