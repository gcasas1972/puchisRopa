import { del } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAdmin, validationError } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { productPatternImages, productPatterns, productImages, products, variants } from "@/lib/db/schema";
import { productInputSchema, productSaleInputSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

function isVercelBlobUrl(url: string) {
  try {
    const hostname = new URL(url).hostname;
    return hostname.endsWith(".public.blob.vercel-storage.com") || hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return validationError("La solicitud no tiene un formato válido.");
  }

  const parsed = productSaleInputSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error.issues[0]?.message ?? "Revisá el estado de venta.");

  try {
    const { id } = await context.params;
    const db = getDatabase();
    const [product] = await db
      .update(products)
      .set({ isSaleEnabled: parsed.data.isSaleEnabled, updatedAt: new Date() })
      .where(eq(products.id, id))
      .returning({ id: products.id });
    if (!product) return NextResponse.json({ error: "El producto no existe." }, { status: 404 });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("No se pudo cambiar el estado de venta del producto.", error);
    return NextResponse.json({ error: "No se pudo cambiar el estado de venta." }, { status: 500 });
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return validationError("La solicitud no tiene un formato válido.");
  }

  const parsed = productInputSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error.issues[0]?.message ?? "Revisá los datos del producto.");

  try {
    const { id } = await context.params;
    const input = parsed.data;
    const db = getDatabase();
    const [existing] = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (!existing) return NextResponse.json({ error: "El producto no existe." }, { status: 404 });
    const [existingPatterns, patternImageRows, legacyImageRows] = await Promise.all([
      db.select().from(productPatterns).where(eq(productPatterns.productId, id)),
      db.select({ imageUrl: productPatternImages.imageUrl })
        .from(productPatternImages)
        .innerJoin(productPatterns, eq(productPatternImages.patternId, productPatterns.id))
        .where(eq(productPatterns.productId, id)),
      db.select({ imageUrl: productImages.imageUrl }).from(productImages).where(eq(productImages.productId, id)),
    ]);
    const oldImageUrls = new Set([
      existing.imageUrl,
      ...patternImageRows.map((image) => image.imageUrl),
      ...legacyImageRows.map((image) => image.imageUrl),
    ]);
    const existingPatternIds = new Set(existingPatterns.map((pattern) => pattern.id));
    const savedPatterns = input.patterns.map((pattern, position) => ({
      ...pattern,
      id: pattern.id && existingPatternIds.has(pattern.id) ? pattern.id : randomUUID(),
      position,
    }));
    const nextImageUrls = savedPatterns.flatMap((pattern) => pattern.imageUrls);
    await db.transaction(async (tx) => {
      await tx
        .update(products)
        .set({
          name: input.name,
          description: input.description,
          category: input.category,
          price: input.price,
          imageUrl: nextImageUrls[0],
          isActive: input.isActive,
          isSaleEnabled: input.isSaleEnabled,
          updatedAt: new Date(),
        })
        .where(eq(products.id, id));

      await tx.update(productPatterns)
        .set({ isActive: false })
        .where(eq(productPatterns.productId, id));
      await tx.insert(productPatterns).values(
        savedPatterns.map(({ id: patternId, name, position }) => ({
          id: patternId,
          productId: id,
          name,
          position,
          isActive: true,
        })),
      ).onConflictDoUpdate({
        target: productPatterns.id,
        set: { name: sql`excluded.name`, position: sql`excluded.position`, isActive: true },
      });

      if (existingPatterns.length > 0) {
        await tx.delete(productPatternImages).where(
          inArray(productPatternImages.patternId, existingPatterns.map((pattern) => pattern.id)),
        );
      }
      await tx.delete(productImages).where(eq(productImages.productId, id));
      await tx.insert(productPatternImages).values(
        savedPatterns.flatMap((pattern) =>
          pattern.imageUrls.map((imageUrl, position) => ({
            id: randomUUID(),
            patternId: pattern.id,
            imageUrl,
            position,
          })),
        ),
      );

      await tx.update(variants).set({ isActive: false }).where(eq(variants.productId, id));
      await tx.insert(variants).values(
        savedPatterns.flatMap((pattern) =>
          pattern.variants.map((variant) => ({
            id: randomUUID(),
            productId: id,
            patternId: pattern.id,
            size: variant.size,
            stock: variant.stock,
            isActive: true,
          })),
        ),
      ).onConflictDoUpdate({
        target: [variants.patternId, variants.size],
        set: { stock: sql`excluded.stock`, isActive: true },
      });
    });

    let warning: string | undefined;
    const removedImageUrls = [...oldImageUrls].filter(
      (imageUrl) => !nextImageUrls.includes(imageUrl) && isVercelBlobUrl(imageUrl),
    );
    if (removedImageUrls.length > 0) {
      try {
        await del(removedImageUrls);
      } catch (error) {
        console.error("El producto se actualizó, pero no se pudieron eliminar algunas fotos anteriores.", error);
        warning = "El producto se guardó, pero no se pudieron quitar algunas fotos anteriores.";
      }
    }

    return NextResponse.json({ ok: true, warning });
  } catch (error) {
    console.error("No se pudo actualizar el producto.", error);
    return NextResponse.json({ error: "No se pudo actualizar el producto." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const { id } = await context.params;
    const db = getDatabase();
    const [product] = await db.select({ id: products.id }).from(products).where(eq(products.id, id)).limit(1);
    if (!product) return NextResponse.json({ error: "El producto no existe." }, { status: 404 });

    await db.transaction(async (tx) => {
      await tx
        .update(products)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(products.id, id));
      await tx.update(variants).set({ isActive: false }).where(and(eq(variants.productId, id), eq(variants.isActive, true)));
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("No se pudo archivar el producto.", error);
    return NextResponse.json({ error: "No se pudo archivar el producto." }, { status: 500 });
  }
}
