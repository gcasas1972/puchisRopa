import { handleUpload } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api";

const maxImageSize = 5 * 1024 * 1024;
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const allowedExtensions = new Set(["jpg", "png", "webp"]);

export async function POST(request: Request) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "Falta configurar Vercel Blob para subir imágenes." }, { status: 503 });
  }

  try {
    const body = await request.json();
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname) => {
        const match = /^products\/[0-9a-f-]+\.(jpg|png|webp)$/i.exec(pathname);
        if (!match || !allowedExtensions.has(match[1].toLowerCase())) {
          throw new Error("La ruta o el formato de la imagen no es válido.");
        }
        return {
          allowedContentTypes: [...allowedTypes],
          maximumSizeInBytes: maxImageSize,
          addRandomSuffix: false,
        };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("No se pudo subir la imagen del producto.", error);
    return NextResponse.json({ error: "No se pudo subir la imagen." }, { status: 500 });
  }
}
