import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ??
    requestHeaders.get("host") ??
    "localhost:3000";
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") ? "http" : "https");
  const siteUrl = new URL(`${protocol}://${host}`);

  return {
    metadataBase: siteUrl,
    title: "Midor — Todo lo que guardas, vuelve a ser útil",
    description:
      "Midor convierte tu archivo de Obsidian, documentos y enlaces en un sistema que puedes preguntar, estudiar y recorrer.",
    icons: {
      icon: "/midor-icon.png",
      apple: "/midor-icon.png",
    },
    openGraph: {
      title: "Midor — Todo lo que guardas, vuelve a ser útil",
      description:
        "Pregunta, aprende y encuentra conexiones dentro de tu propio archivo.",
      type: "website",
      locale: "es_CL",
      url: siteUrl,
      images: [
        {
          url: "/og.png",
          width: 1736,
          height: 906,
          alt: "Midor — Todo lo que guardas, vuelve a ser útil",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: "Midor — Todo lo que guardas, vuelve a ser útil",
      description:
        "Pregunta, aprende y encuentra conexiones dentro de tu propio archivo.",
      images: ["/og.png"],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
