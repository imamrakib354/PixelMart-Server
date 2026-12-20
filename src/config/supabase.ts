import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!url || !secretKey) {
  throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are required");
}

// Server-side client with the secret key: it must never be sent to the browser or logged.
export const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Private bucket that holds product ZIP files.
export const productBucket = process.env.SUPABASE_BUCKET_NAME ?? "pixelmart-products";
