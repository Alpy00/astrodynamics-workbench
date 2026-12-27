import type { Metadata } from "next";
import { connection } from "next/server";

import { LateNotice } from "@/components/late-notice";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { BRAND, HOSTED, TAGLINE } from "@/lib/brand";

import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
import "./design.css";
import "./stage.css";

export async function generateMetadata(): Promise<Metadata> {
  if (process.env.WORKBENCH_DESKTOP !== "1") await connection();
  const metadataBase = new URL(process.env.SITE_URL ?? "http://localhost:3000");
  const description =
    "Fly real orbits, Moon landings and space missions. Every path is calculated, explained in plain words, and backed by the full maths.";
  const images = [{ url: "/og.png", width: 1200, height: 630, alt: `${BRAND}: ${TAGLINE}` }];

  return {
    metadataBase,
    title: { default: `${BRAND} · ${TAGLINE}`, template: `%s · ${BRAND}` },
    description,
    openGraph: { type: "website", title: BRAND, description, images },
    twitter: { card: "summary_large_image", title: BRAND, description, images: ["/og.png"] },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <SiteHeader />
        <main id="main-content">{children}</main>
        <SiteFooter />
        {HOSTED ? <LateNotice /> : null}
      </body>
    </html>
  );
}
