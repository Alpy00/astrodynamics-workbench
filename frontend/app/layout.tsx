import type { Metadata } from "next";
import { connection } from "next/server";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  if (process.env.WORKBENCH_DESKTOP !== "1") await connection();
  const metadataBase = new URL(process.env.SITE_URL ?? "http://localhost:3000");
  const description =
    "Interactive orbital mechanics laboratories with documented equations, units, reference frames, and model assumptions.";

  return {
    metadataBase,
    title: {
      default: "Astrodynamics Workbench",
      template: "%s · Astrodynamics Workbench",
    },
    description,
    openGraph: {
      type: "website",
      title: "Astrodynamics Workbench",
      description,
      images: [{ url: "/og.png", width: 1731, height: 909, alt: "Earth–Mars Mission Design" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Astrodynamics Workbench",
      description,
      images: ["/og.png"],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        <a className="skip-link" href="#main-content">Skip to workbench</a>
        <SiteHeader />
        <main id="main-content">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
