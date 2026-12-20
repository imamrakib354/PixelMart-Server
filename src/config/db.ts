import "dotenv/config";
import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("MONGODB_URI is required");
}

// One shared client for the whole app (same database as the frontend's Better Auth setup).
export const client = new MongoClient(uri);

export const db = client.db("PixelMart_DB");

export async function connectToMongoDB() {
  await client.connect();
  console.log("MongoDB connected successfully!");
  return client;
}

export async function disconnectFromMongoDB() {
  await client.close();
}
