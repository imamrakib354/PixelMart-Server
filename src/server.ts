import "dotenv/config";
import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";
import { ensureCategoryIndexes } from "./modules/category/category.model.ts";
import { ensureProductIndexes } from "./modules/product/product.model.ts";
import { ensureSellerIndexes } from "./modules/seller/seller.model.ts";
import { ensureAdminGuard } from "./modules/admin/admin.service.ts";

const port = Number(process.env.PORT ?? 5000);

async function startServer() {
  await connectToMongoDB();
  await ensureSellerIndexes();
  await ensureCategoryIndexes();
  await ensureProductIndexes();
  await ensureAdminGuard();

  app.listen(port, () => {
    console.log(`PixelMart API listening on http://localhost:${port}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exitCode = 1;
});
