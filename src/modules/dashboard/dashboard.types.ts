/** How many months the charts can show. */
export const MONTH_CHOICES = [3, 6, 12] as const;
export type MonthCount = (typeof MONTH_CHOICES)[number];

/** The chart period, worked out once per request in Bangladesh time. */
export type ChartPeriod = {
  /** Every month of the period, oldest first, e.g. ["2026-11", "2026-12"]. */
  months: string[];
  /** The first moment of the period. */
  start: Date;
  /** The first moment of the period before it (the same number of months), to compare with. */
  previousStart: Date;
};

export type MonthlyRevenue = { month: string; revenuePaisa: number; orders: number };
export type MonthlyUsers = { month: string; buyers: number; sellers: number; admins: number };
export type MonthlySales = { month: string; units: number; earningsPaisa: number };

export type CategoryCount = { id: string; name: string; slug: string; count: number };

export type BestSeller = {
  id: string;
  name: string;
  thumbnailUrl: string;
  units: number;
  earningsPaisa: number;
  averageRating: number;
  totalReviews: number;
};

export type LibraryProduct = {
  id: string;
  name: string;
  thumbnailUrl: string;
  fileType: string;
  fileSize: number;
  purchasedAt: Date;
  /** Null when the buyer has not downloaded it yet. */
  lastAccessedAt: Date | null;
};
