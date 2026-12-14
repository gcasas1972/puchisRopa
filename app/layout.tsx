import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "../styles.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.pachus.com.ar"),
  alternates: {
    canonical: "/",
  },
  title: "Ropa para perros para eventos | Pachus",
  description:
    "Encontrá ropa para perros de alta calidad, cómoda y con estilo para fiestas, casamientos y eventos especiales. Conocé la colección Pachus.",
  applicationName: "Pachus",
  category: "shopping",
  openGraph: {
    type: "website",
    locale: "es_AR",
    url: "/",
    siteName: "Pachus",
    title: "Ropa para perros para eventos | Pachus",
    description:
      "Ropa para perros de alta calidad, cómoda y con estilo para fiestas, casamientos y eventos especiales.",
    images: [
      {
        url: "/images/saludando.webp",
        alt: "Perrita feliz con ropa Pachus",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Ropa para perros para eventos | Pachus",
    description:
      "Ropa para perros de alta calidad, cómoda y con estilo para fiestas, casamientos y eventos especiales.",
    images: ["/images/saludando.webp"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
