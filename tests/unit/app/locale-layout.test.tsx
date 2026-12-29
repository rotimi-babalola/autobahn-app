import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildLocalizedMetadata, ROOT_VIEWPORT } from "@/lib/seo-metadata";

class NotFoundSignal extends Error {
  constructor() {
    super("NEXT_NOT_FOUND");
  }
}

const notFoundMock = vi.fn(() => {
  throw new NotFoundSignal();
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/en",
}));

vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "--font-inter" }),
}));

vi.mock("@vercel/analytics/next", () => ({
  Analytics: () => null,
}));

vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/app/globals.css", () => ({}));

import LocaleLayout, {
  generateMetadata,
  generateStaticParams,
  viewport,
} from "@/app/[locale]/layout";
import { dynamicParams as homeDynamicParams } from "@/app/[locale]/page";

describe("localized App Router root layout (src/app/[locale]/layout.tsx)", () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("statically generates supported locales (en, de), disables dynamicParams on the home page while allowing nested on-demand ISR routes, and exports ROOT_VIEWPORT", () => {
    expect(homeDynamicParams).toBe(false);
    expect(generateStaticParams()).toEqual([{ locale: "en" }, { locale: "de" }]);
    expect(viewport).toEqual(ROOT_VIEWPORT);
  });

  it("builds localized metadata for en and de and invokes notFound() for unsupported locales", async () => {
    vi.stubEnv("SITE_URL", "https://bahnblick.de");

    await expect(generateMetadata({ params: Promise.resolve({ locale: "en" }) })).resolves.toEqual(
      buildLocalizedMetadata("en"),
    );
    await expect(generateMetadata({ params: Promise.resolve({ locale: "de" }) })).resolves.toEqual(
      buildLocalizedMetadata("de"),
    );

    await expect(generateMetadata({ params: Promise.resolve({ locale: "fr" }) })).rejects.toThrow(
      NotFoundSignal,
    );
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("renders authoritative <html lang={locale}> for en and de and invokes notFound() for unsupported locales", async () => {
    const deTree = await LocaleLayout({
      params: Promise.resolve({ locale: "de" }),
      children: <main>Hallo Autobahn</main>,
    });
    const deHtml = renderToStaticMarkup(deTree);
    expect(deHtml).toContain('<html lang="de" class="--font-inter">');
    expect(deHtml).toContain("<main>Hallo Autobahn</main>");

    const enTree = await LocaleLayout({
      params: Promise.resolve({ locale: "en" }),
      children: <main>Hello Autobahn</main>,
    });
    const enHtml = renderToStaticMarkup(enTree);
    expect(enHtml).toContain('<html lang="en" class="--font-inter">');
    expect(enHtml).toContain("<main>Hello Autobahn</main>");

    await expect(
      LocaleLayout({
        params: Promise.resolve({ locale: "unknown" }),
        children: <main>Nope</main>,
      }),
    ).rejects.toThrow(NotFoundSignal);
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });
});
