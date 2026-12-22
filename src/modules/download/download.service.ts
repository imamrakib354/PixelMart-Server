import { ObjectId } from "mongodb";
import { productBucket, supabase } from "../../config/supabase.ts";
import { findPurchaseDate } from "../order/order.service.ts";
import { productCollection } from "../product/product.model.ts";
import { downloadCollection } from "./download.types.ts";

// Opens the private file of a product this buyer paid for. Returns an error with its status when
// that is not allowed. The storage path and the signed link stay on the server.
export async function openPurchasedFile(buyerId: string, productId: string) {
  // Only a payment the gateway verified unlocks the file. A product the buyer did not buy and a
  // product that does not exist get the same answer.
  if (!(await findPurchaseDate(buyerId, productId))) {
    return { status: 404, message: "You have not bought this product." };
  }

  // Any status is fine: buyers keep the products they paid for after these are archived.
  const _id = new ObjectId(productId);
  const product = await productCollection.findOne(
    { _id },
    { projection: { storageKey: 1, fileName: 1 } }
  );
  if (!product) return { status: 410, message: "This file is not available any more." };

  const { data, error } = await supabase.storage
    .from(productBucket)
    .createSignedUrl(product.storageKey, 60);
  const file = error ? null : await fetch(data.signedUrl);
  if (!file?.ok || !file.body) {
    console.error("Could not open a purchased file:", productId, error?.message ?? file?.status);
    return { status: 502, message: "Could not open the file. Please try again." };
  }

  // Remember the access only now that the buyer really gets the file.
  await downloadCollection.updateOne(
    { buyerId, productId: _id },
    { $set: { lastAccessedAt: new Date() } },
    { upsert: true }
  );
  return { file, fileName: product.fileName };
}
