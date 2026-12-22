import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { openPurchasedFile } from "./download.service.ts";

// GET /downloads/:productId - sends the file itself, so no storage link ever reaches the browser.
export async function downloadProduct(req: Request, res: Response) {
  try {
    const productId = String(req.params.productId);
    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({ message: "Invalid product id." });
    }

    const result = await openPurchasedFile(req.user!.id, productId);
    if (!result.file) return res.status(result.status).json({ message: result.message });

    res.attachment(result.fileName);
    res.setHeader("Cache-Control", "private, no-store");
    const size = result.file.headers.get("content-length");
    if (size) res.setHeader("Content-Length", size);
    // Passes the file on in small pieces instead of loading it into memory first.
    await pipeline(Readable.fromWeb(result.file.body as ReadableStream), res);
  } catch (error) {
    console.error("Failed to send a purchased file:", error);
    // When the file already started, the connection can only be closed.
    if (res.headersSent) return res.destroy();
    return res.status(500).json({ message: "Could not download the file." });
  }
}
