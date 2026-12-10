import { randomUUID } from "node:crypto";
import { and, eq, gte, sql } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { orderItems, orders, productPatterns, products, variants } from "@/lib/db/schema";

type OrderCustomer = {
  name: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
};

type OrderLineInput = {
  variantId: string;
  quantity: number;
  expectedUnitPrice?: number;
};

type CreateOrderInput = {
  channel: "online" | "pos";
  status: "pending" | "confirmed";
  customer: OrderCustomer | null;
  items: OrderLineInput[];
};

export class OutOfStockError extends Error {}
export class PriceChangedError extends Error {}

export async function createOrder({ channel, status, customer, items }: CreateOrderInput) {
  const db = getDatabase();
  const orderId = randomUUID();
  const orderNumber = `PCH-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${orderId.slice(0, 6).toUpperCase()}`;

  const result = await db.transaction(async (tx) => {
    const savedItems: Array<{
      id: string;
      orderId: string;
      variantId: string;
      productName: string;
      patternName: string;
      size: string;
      unitPrice: number;
      quantity: number;
    }> = [];
    let total = 0;

    for (const item of items) {
      const [variant] = await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} - ${item.quantity}` })
        .where(
          and(
            eq(variants.id, item.variantId),
            eq(variants.isActive, true),
            gte(variants.stock, item.quantity),
          ),
        )
        .returning();

      if (!variant) throw new OutOfStockError("Un talle ya no tiene stock suficiente.");
      const [product] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, variant.productId), eq(products.isActive, true)))
        .limit(1);
      if (!product) throw new OutOfStockError("Uno de los productos ya no está disponible.");
      if (channel === "online" && !product.isSaleEnabled) {
        throw new OutOfStockError("La venta online de uno de los productos está pausada.");
      }
      if (item.expectedUnitPrice !== undefined && product.price !== item.expectedUnitPrice) {
        throw new PriceChangedError("Cambió el precio de un producto. Actualizá el panel y revisá el total.");
      }
      const [pattern] = await tx
        .select()
        .from(productPatterns)
        .where(and(eq(productPatterns.id, variant.patternId), eq(productPatterns.isActive, true)))
        .limit(1);
      if (!pattern) throw new OutOfStockError("Uno de los estampados ya no está disponible.");

      total += product.price * item.quantity;
      savedItems.push({
        id: randomUUID(),
        orderId,
        variantId: variant.id,
        productName: product.name,
        patternName: pattern.name,
        size: variant.size,
        unitPrice: product.price,
        quantity: item.quantity,
      });
    }

    await tx.insert(orders).values({
      id: orderId,
      orderNumber,
      channel,
      status,
      customerName: customer?.name ?? null,
      customerEmail: customer?.email.toLowerCase() ?? null,
      customerPhone: customer?.phone ?? null,
      customerAddress: customer?.address ?? null,
      notes: customer?.notes ?? "",
      total,
    });
    await tx.insert(orderItems).values(savedItems);
    return { orderNumber, total };
  });

  return result;
}
