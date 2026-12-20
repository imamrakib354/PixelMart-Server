import "dotenv/config";
import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";

const port = Number(process.env.PORT ?? 5000);

async function startServer() {
  await connectToMongoDB();

  app.listen(port, () => {
    console.log(`PixelMart API listening on http://localhost:${port}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exitCode = 1;
});
