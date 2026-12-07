import { asc, eq } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { productPatternImages, productPatterns, products, variants } from "@/lib/db/schema";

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
  const patternRows = await db
    .select()
    .from(productPatterns)
    .where(eq(productPatterns.isActive, true))
    .orderBy(asc(productPatterns.position));
  const imageRows = await db
    .select()
    .from(productPatternImages)
    .orderBy(asc(productPatternImages.position));

  return productRows.map((product) => ({
    ...product,
    patterns: patternRows
      .filter((pattern) => pattern.productId === product.id)
      .map((pattern) => ({
        id: pattern.id,
        name: pattern.name,
        isActive: pattern.isActive,
        imageUrls: imageRows
          .filter((image) => image.patternId === pattern.id)
          .map((image) => image.imageUrl),
      })),
    imageUrls: imageRows
      .filter((image) => patternRows.some((pattern) => pattern.id === image.patternId && pattern.productId === product.id))
      .map((image) => image.imageUrl)
      .concat(patternRows.some((pattern) => pattern.productId === product.id) ? [] : [product.imageUrl]),
    variants: variantRows
      .filter((variant) => variant.productId === product.id && (includeInactive || variant.isActive))
      .map((variant) => ({
        id: variant.id,
        patternId: variant.patternId,
        patternName: patternRows.find((pattern) => pattern.id === variant.patternId)?.name ?? "",
        size: variant.size,
        stock: variant.stock,
        isActive: variant.isActive,
      })),
  }));
}

export function getPublicCatalog() {
  return loadCatalog(false);
}

export function getAdminCatalog() {
  return loadCatalog(true);
}
