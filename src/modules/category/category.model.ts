import type { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export interface Category {
  _id: ObjectId;
  name: string;
  slug: string;
  description: string;
  icon: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const categoryCollection = db.collection<Category>("categories");

// The 8 launch categories from docs/database/SEED_DATA_PLAN.md.
const defaultCategories = [
  ["Website Templates", "website-templates", "layout-template"],
  ["UI Kits", "ui-kits", "layout-grid"],
  ["Source Code", "source-code", "code"],
  ["Graphics", "graphics", "image"],
  ["Illustrations", "illustrations", "pen-tool"],
  ["E-books", "e-books", "book-open"],
  ["Presentation Templates", "presentation-templates", "presentation"],
  ["Fonts & Icons", "fonts-icons", "type"],
] as const;

// Run once at startup: unique slug index, and seed the categories when the collection is empty.
export async function ensureCategoryIndexes() {
  await categoryCollection.createIndex({ slug: 1 }, { unique: true });

  if ((await categoryCollection.estimatedDocumentCount()) > 0) return;

  const now = new Date();
  await categoryCollection.insertMany(
    defaultCategories.map(([name, slug, icon], index) => ({
      name,
      slug,
      description: `${name} for your next project.`,
      icon,
      sortOrder: index + 1,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    })) as Category[]
  );
}
