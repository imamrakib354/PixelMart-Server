import { categoryCollection } from "./category.model.ts";

// Only active categories, in display order.
export async function listActiveCategories() {
  return categoryCollection
    .find({ isActive: true }, { projection: { name: 1, slug: 1 } })
    .sort({ sortOrder: 1 })
    .toArray();
}
