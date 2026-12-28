import "server-only";
import type { Metadata, Viewport } from "next";
import { assertServerRuntime, getServerEnv } from "@/lib/env";

assertServerRuntime("Root SEO metadata");

export const ROOT_VIEWPORT: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
};

const SITE_NAME = "Autobahn Co-Pilot";
const ROOT_TITLE_DEFAULT = "Autobahn Co-Pilot — Live Traffic, Roadworks, Weather & Fuel/EV";
const ROOT_TITLE_TEMPLATE = "%s | Autobahn Co-Pilot";
const ROOT_DESCRIPTION =
  "Live German Autobahn closures, roadworks, ETA-aligned DWD weather & NINA alerts, Reisewelle holiday congestion, and off-exit fuel or EV charging stops.";

export function buildRootMetadata(): Metadata {
  assertServerRuntime("Root SEO metadata");
  const { SITE_URL } = getServerEnv();

  return {
    metadataBase: new URL(SITE_URL),
    alternates: {
      canonical: "/",
    },
    title: {
      default: ROOT_TITLE_DEFAULT,
      template: ROOT_TITLE_TEMPLATE,
    },
    description: ROOT_DESCRIPTION,
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title: ROOT_TITLE_DEFAULT,
      description: ROOT_DESCRIPTION,
      url: "/",
      locale: "en_US",
      alternateLocale: ["de_DE"],
    },
    twitter: {
      card: "summary_large_image",
      title: ROOT_TITLE_DEFAULT,
      description: ROOT_DESCRIPTION,
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "Autobahn",
    },
    icons: {
      icon: [
        { url: "/icon.svg", type: "image/svg+xml" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    },
  };
}
