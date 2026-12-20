import "dotenv/config";
import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";
import { ensureSellerIndexes } from "./modules/seller/seller.model.ts";

const port = Number(process.env.PORT ?? 5000);

async function startServer() {
  await connectToMongoDB();
  await ensureSellerIndexes();

  app.listen(port, () => {
    console.log(`PixelMart API listening on http://localhost:${port}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exitCode = 1;
});
