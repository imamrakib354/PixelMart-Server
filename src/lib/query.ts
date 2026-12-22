// Small helpers for reading list query strings (?page=1&search=...&from=2026-12-01).
import type { Request } from "express";

const MAX_LIMIT = 50;
const MAX_SEARCH = 100;

export function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

// Returns the value only when it is one of the allowed words, otherwise "".
export function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | "" {
  return allowed.includes(text(value) as T) ? (text(value) as T) : "";
}

// Reads a positive whole number from the query string, or returns the fallback.
export function positiveNumber(value: unknown, fallback: number) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

export function readPaging(query: Request["query"], defaultLimit: number) {
  return {
    page: positiveNumber(query.page, 1),
    limit: Math.min(positiveNumber(query.limit, defaultLimit), MAX_LIMIT),
  };
}

export function pageInfo(paging: { page: number; limit: number }, total: number) {
  return { ...paging, total, totalPages: Math.ceil(total / paging.limit) };
}

// Makes user input safe to use inside a regular expression.
export function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The search box text as a safe pattern ("" = no search). A leading "#" of an order id is ignored.
export function readSearch(value: unknown) {
  return escapeRegex(text(value).slice(0, MAX_SEARCH).replace(/^#/, ""));
}

// Reads a "YYYY-MM-DD" date as a Bangladesh calendar day: its first or its last moment.
// Returns undefined when empty and null when the value is not a real date.
export function readDate(value: unknown, endOfDay: boolean) {
  const raw = text(value);
  if (!raw) return undefined;
  const isRealDate =
    /^\d{4}-\d{2}-\d{2}$/.test(raw) &&
    !Number.isNaN(Date.parse(raw)) &&
    new Date(raw).toISOString().slice(0, 10) === raw;
  if (!isRealDate) return null;
  return new Date(`${raw}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+06:00`);
}

export type DateRange = { from?: Date; to?: Date };

// Reads ?from= and ?to=. Returns a message when they are not usable.
export function readDateRange(query: Request["query"]): DateRange | string {
  const from = readDate(query.from, false);
  const to = readDate(query.to, true);
  if (from === null || to === null) return "Dates must be real dates in YYYY-MM-DD format.";
  if (from && to && from > to) return "The start date must be on or before the end date.";
  return { from, to };
}

// MongoDB condition for a date field, or undefined when no date was chosen.
export function dateFilter({ from, to }: DateRange) {
  if (!from && !to) return undefined;
  return { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
}
