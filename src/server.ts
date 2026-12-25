import "dotenv/config";
import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";
import { ensureCartIndexes } from "./modules/cart/cart.model.ts";
import { ensureCategoryIndexes } from "./modules/category/category.model.ts";
import { ensureDownloadIndexes } from "./modules/download/download.types.ts";
import { ensureOrderIndexes } from "./modules/order/order.model.ts";
import { ensurePaymentIndexes } from "./modules/payment/payment.model.ts";
import { ensureProductIndexes } from "./modules/product/product.model.ts";
import { ensureSearchIndexes } from "./modules/recommendation/search.model.ts";
import { ensureReviewIndexes } from "./modules/review/review.types.ts";
import { ensureSellerIndexes } from "./modules/seller/seller.model.ts";
import { ensureUserIndexes } from "./modules/user/user.model.ts";
import { ensureAdminGuard } from "./modules/admin/admin.service.ts";

const port = Number(process.env.PORT ?? 5000);

async function startServer() {
  await connectToMongoDB();
  await ensureSellerIndexes();
  await ensureCategoryIndexes();
  await ensureProductIndexes();
  await ensureCartIndexes();
  await ensureOrderIndexes();
  await ensurePaymentIndexes();
  await ensureReviewIndexes();
  await ensureDownloadIndexes();
  await ensureSearchIndexes();
  await ensureUserIndexes();
  await ensureAdminGuard();

  app.listen(port, () => {
    console.log(`PixelMart API listening on http://localhost:${port}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exitCode = 1;
});
