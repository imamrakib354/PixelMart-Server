import "dotenv/config";
import express, {
  type Express,
  type Request,
  type Response,
} from "express";
import cors from "cors";

const app: Express = express();

app.use(
  cors({
    origin: new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000")
      .origin,
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (req: Request, res: Response) => {
  res.send("PixelMart API is running");
});

export default app;
