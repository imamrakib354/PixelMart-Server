import "dotenv/config";
import express, {
  type Express,
  type NextFunction,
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

// Last: answers with plain JSON, so an error never shows the server's code or file paths.
app.use((req: Request, res: Response) => {
  res.status(404).json({ message: "Route not found." });
});

app.use(
  (error: { status?: number }, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    // Broken JSON or a body that is too large (4xx) is the caller's mistake.
    const status = error.status && error.status < 500 ? error.status : 500;
    if (status === 500) console.error("Unexpected error:", error);
    res.status(status).json({
      message: status === 500 ? "Something went wrong. Please try again." : "Invalid request.",
    });
  }
);

export default app;
