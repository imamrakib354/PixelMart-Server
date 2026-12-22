import "dotenv/config";
import express, {
  type Express,
  type Request,
  type Response,
} from "express";
import cors from "cors";
import { stripeWebhook } from "./modules/payment/payment.controller.ts";
import routes from "./routes/index.ts";

const app: Express = express();

app.use(
  cors({
    origin: new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000")
      .origin,
  })
);

// Must stay before express.json(): Stripe signs the raw body, so it cannot be parsed first.
app.post(
  "/api/v1/payments/stripe/webhook",
  express.raw({ type: "application/json" }),
  stripeWebhook
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (req: Request, res: Response) => {
  res.send("PixelMart API is running");
});

// All feature routes live under the API base path.
app.use("/api/v1", routes);

export default app;
