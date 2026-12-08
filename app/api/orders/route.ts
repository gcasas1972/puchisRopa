import { NextResponse } from "next/server";
import { createOrder, OutOfStockError } from "@/lib/orders";
import { orderInputSchema } from "@/lib/validation";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "La solicitud no tiene un formato válido." }, { status: 400 });
  }

  const parsed = orderInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Revisá los datos del pedido." }, { status: 400 });
  }

  try {
    const result = await createOrder({
      ...parsed.data,
      channel: "online",
      status: "pending",
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof OutOfStockError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("No se pudo registrar el pedido.", error);
    return NextResponse.json({ error: "No se pudo registrar el pedido. Intentá nuevamente." }, { status: 500 });
  }
}
