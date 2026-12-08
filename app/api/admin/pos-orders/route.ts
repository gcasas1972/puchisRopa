import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api";
import { createOrder, OutOfStockError, PriceChangedError } from "@/lib/orders";
import { posOrderInputSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "La solicitud no tiene un formato válido." }, { status: 400 });
  }

  const parsed = posOrderInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Revisá los productos de la venta." }, { status: 400 });
  }

  try {
    const result = await createOrder({
      ...parsed.data,
      channel: "pos",
      status: "confirmed",
      customer: null,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof OutOfStockError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof PriceChangedError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("No se pudo finalizar la venta de mostrador.", error);
    return NextResponse.json({ error: "No se pudo finalizar la venta. Intentá nuevamente." }, { status: 500 });
  }
}
