import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { LocalizedI18nProvider } from "@/components/LocalizedI18nProvider";
import { isLocale, SUPPORTED_LOCALES, type Locale } from "@/i18n/types";
import { buildLocalizedMetadata, ROOT_VIEWPORT } from "@/lib/seo-metadata";
import "../globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const viewport: Viewport = ROOT_VIEWPORT;

export const dynamicParams = false;

export function generateStaticParams(): Array<{ locale: Locale }> {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

interface LocaleRouteParams {
  readonly params: Promise<{ readonly locale: string }>;
}

async function resolveLocale(params: LocaleRouteParams["params"]): Promise<Locale> {
  const { locale } = await params;
  if (!isLocale(locale)) {
    notFound();
  }
  return locale;
}

export async function generateMetadata({ params }: LocaleRouteParams): Promise<Metadata> {
  const locale = await resolveLocale(params);
  return buildLocalizedMetadata(locale);
}

interface LocaleLayoutProps extends LocaleRouteParams {
  readonly children: ReactNode;
}

export default async function LocaleLayout({ params, children }: Readonly<LocaleLayoutProps>) {
  const locale = await resolveLocale(params);

  return (
    <html lang={locale} className={inter.variable}>
      <body className="min-h-dvh">
        <LocalizedI18nProvider initialLocale={locale}>{children}</LocalizedI18nProvider>
        <Analytics />
      </body>
    </html>
  );
}
