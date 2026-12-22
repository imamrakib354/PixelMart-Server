import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { oneOf, readPaging, readSearch, text } from "../../lib/query.ts";
import {
  checkEligibility,
  createReview,
  deleteReview,
  findAdminReviews,
  findBuyerReviews,
  findEligibleProducts,
  findProductReviews,
  findSellerReviews,
  removeReview,
  updateReview,
} from "./review.service.ts";
import {
  MAX_COMMENT,
  MAX_REASON,
  REVIEW_SORTS,
  ReviewError,
  type ReviewStatus,
} from "./review.types.ts";

const DAY = 24 * 60 * 60 * 1000;
const STATUSES: ReviewStatus[] = ["published", "removed"];

// ?rating= as a number from 1 to 5 (0 = every rating) and ?sort= (newest when it is not known).
function readFilters(query: Request["query"]) {
  return {
    rating: Number(oneOf(query.rating, ["1", "2", "3", "4", "5"])),
    sort: oneOf(query.sort, REVIEW_SORTS) || ("newest" as const),
  };
}

// Reads and checks { rating, comment }. Every other field of the body is ignored.
function readReview(body: { rating?: unknown; comment?: unknown } | undefined) {
  const rating = body?.rating;
  const comment = text(body?.comment);
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ReviewError(400, "Rating must be a whole number from 1 to 5.");
  }
  if (!comment) throw new ReviewError(400, "Write a comment about the product.");
  if (comment.length > MAX_COMMENT) {
    throw new ReviewError(400, `The comment must be ${MAX_COMMENT} characters or shorter.`);
  }
  return { rating, comment };
}

function readId(value: unknown, name: "product" | "review") {
  const id = text(value);
  if (!/^[0-9a-f]{24}$/i.test(id) || !ObjectId.isValid(id)) {
    throw new ReviewError(400, `Invalid ${name} id.`);
  }
  return id.toLowerCase();
}

// Sends a ReviewError with its own status, and anything unexpected as a 500.
function sendError(res: Response, error: unknown, message: string) {
  if (error instanceof ReviewError) {
    return res.status(error.status).json({ message: error.message });
  }
  console.error(message, error);
  return res.status(500).json({ message });
}

// GET /products/:id/reviews (public) ?rating=5&period=30&sort=highest&page=2
export async function getProductReviews(req: Request, res: Response) {
  try {
    const days = Number(oneOf(req.query.period, ["30", "90", "365"]));
    const result = await findProductReviews(readId(req.params.id, "product"), {
      ...readFilters(req.query),
      since: days ? new Date(Date.now() - days * DAY) : undefined,
      ...readPaging(req.query, 4),
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "Could not load the reviews.");
  }
}

// GET /products/:id/review-eligibility (buyer)
export async function getEligibility(req: Request, res: Response) {
  try {
    const productId = readId(req.params.id, "product");
    const { message, review } = await checkEligibility(req.user!.id, productId);
    return res.json({ canReview: !message, message, review });
  } catch (error) {
    return sendError(res, error, "Could not check if you can review this product.");
  }
}

// POST /reviews (buyer) { productId, rating, comment }
export async function addReview(req: Request, res: Response) {
  try {
    const productId = readId(req.body?.productId, "product");
    const reviewId = await createReview(req.user!.id, { productId, ...readReview(req.body) });
    return res.status(201).json({ reviewId });
  } catch (error) {
    return sendError(res, error, "Could not save your review.");
  }
}

// PATCH /reviews/:id (buyer, own published review) { rating, comment }
export async function editReview(req: Request, res: Response) {
  try {
    await updateReview(req.user!.id, readId(req.params.id, "review"), readReview(req.body));
    return res.json({ message: "Your review was updated." });
  } catch (error) {
    return sendError(res, error, "Could not update your review.");
  }
}

// DELETE /reviews/:id (buyer, own published review)
export async function removeOwnReview(req: Request, res: Response) {
  try {
    await deleteReview(req.user!.id, readId(req.params.id, "review"));
    return res.json({ message: "Your review was deleted." });
  } catch (error) {
    return sendError(res, error, "Could not delete your review.");
  }
}

// GET /buyer/reviews ?status=published&sort=newest&page=1
export async function getBuyerReviews(req: Request, res: Response) {
  try {
    const result = await findBuyerReviews(req.user!.id, {
      status: oneOf(req.query.status, STATUSES) || "published",
      sort: readFilters(req.query).sort,
      ...readPaging(req.query, 5),
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "Could not load your reviews.");
  }
}

// GET /buyer/reviews/eligible-products ?page=1
export async function getEligibleProducts(req: Request, res: Response) {
  try {
    return res.json(await findEligibleProducts(req.user!.id, readPaging(req.query, 5)));
  } catch (error) {
    return sendError(res, error, "Could not load the products you can review.");
  }
}

// GET /seller/reviews ?productId=...&rating=4&sort=newest&page=1
export async function getSellerReviews(req: Request, res: Response) {
  try {
    const result = await findSellerReviews(req.user!.id, {
      productId: text(req.query.productId) && readId(req.query.productId, "product"),
      ...readFilters(req.query),
      ...readPaging(req.query, 5),
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "Could not load your reviews.");
  }
}

// GET /admin/reviews ?search=orbit&status=published&rating=5&sort=newest&page=1
export async function getAdminReviews(req: Request, res: Response) {
  try {
    const result = await findAdminReviews({
      search: readSearch(req.query.search),
      status: oneOf(req.query.status, STATUSES) || "published",
      ...readFilters(req.query),
      ...readPaging(req.query, 10),
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, "Could not load reviews.");
  }
}

// PATCH /admin/reviews/:id/remove { moderationReason }
export async function moderateReview(req: Request, res: Response) {
  try {
    const reviewId = readId(req.params.id, "review");
    const reason = text(req.body?.moderationReason);
    if (!reason || reason.length > MAX_REASON) {
      return res
        .status(400)
        .json({ message: `Give a moderation reason of 1 to ${MAX_REASON} characters.` });
    }
    await removeReview(req.user!.id, reviewId, reason);
    return res.json({ message: "The review was removed." });
  } catch (error) {
    return sendError(res, error, "Could not remove the review.");
  }
}
