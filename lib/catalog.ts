import { asc, eq } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { productImages, products, variants } from "@/lib/db/schema";

async function loadCatalog(includeInactive: boolean) {
  const db = getDatabase();
  const productRows = await db
    .select()
    .from(products)
    .where(includeInactive ? undefined : eq(products.isActive, true))
    .orderBy(asc(products.createdAt));

  if (productRows.length === 0) return [];
  const variantRows = await db
    .select()
    .from(variants)
    .where(includeInactive ? undefined : eq(variants.isActive, true));
  const imageRows = await db
    .select()
    .from(productImages)
    .orderBy(asc(productImages.position));

  return productRows.map((product) => ({
    ...product,
    imageUrls: imageRows
      .filter((image) => image.productId === product.id)
      .map((image) => image.imageUrl)
      .filter((imageUrl, index, imageUrls) => imageUrls.indexOf(imageUrl) === index)
      .concat(
        imageRows.some((image) => image.productId === product.id)
          ? []
          : [product.imageUrl],
      ),
    variants: variantRows
      .filter((variant) => variant.productId === product.id && (includeInactive || variant.isActive))
      .map(({ id, size, stock, isActive }) => ({ id, size, stock, isActive })),
  }));
}

export function getPublicCatalog() {
  return loadCatalog(false);
}

export function getAdminCatalog() {
  return loadCatalog(true);
}
