import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertValidPng } from "../../helpers/png";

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
}));

import CorridorOpenGraphImage, {
  alt,
  contentType,
  dynamicParams,
  generateStaticParams,
  size,
} from "@/app/[locale]/autobahn/[roadId]/opengraph-image";

describe("dynamic corridor Open Graph image route (src/app/[locale]/autobahn/[roadId]/opengraph-image.tsx)", () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exports exact 1200x630 dimensions, image/png content type, Bahnblick alt text, and on-demand dynamicParams without build-time fan-out", () => {
    expect(size).toEqual({ width: 1200, height: 630 });
    expect(contentType).toBe("image/png");
    expect(typeof alt).toBe("string");
    expect(alt.trim().length).toBeGreaterThan(20);
    expect(alt).toContain("Bahnblick");
    expect(dynamicParams).toBe(true);
    expect(generateStaticParams()).toEqual([]);
  });

  it("renders valid, deterministic, localized 1200x630 PNG cards in German and English with zero external network fetches", async () => {
    const blockedFetch = vi.fn(() => {
      throw new Error("Unexpected external network fetch during corridor Open Graph rendering");
    });
    vi.stubGlobal("fetch", blockedFetch);

    const deA3First = await CorridorOpenGraphImage({
      params: Promise.resolve({ locale: "de", roadId: "a3" }),
    });
    const deA3Second = await CorridorOpenGraphImage({
      params: { locale: "de", roadId: "a3" },
    });
    const enA3 = await CorridorOpenGraphImage({
      params: Promise.resolve({ locale: "en", roadId: "a3" }),
    });
    const enA7 = await CorridorOpenGraphImage({
      params: Promise.resolve({ locale: "en", roadId: "a7" }),
    });
    const deA995 = await CorridorOpenGraphImage({
      params: Promise.resolve({ locale: "de", roadId: "a995" }),
    });

    for (const response of [deA3First, deA3Second, enA3, enA7, deA995]) {
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toMatch(/^image\/png\b/i);
    }

    const deA3FirstBytes = new Uint8Array(await deA3First.arrayBuffer());
    const deA3SecondBytes = new Uint8Array(await deA3Second.arrayBuffer());
    const enA3Bytes = new Uint8Array(await enA3.arrayBuffer());
    const enA7Bytes = new Uint8Array(await enA7.arrayBuffer());
    const deA995Bytes = new Uint8Array(await deA995.arrayBuffer());

    expect(blockedFetch).not.toHaveBeenCalled();

    for (const bytes of [deA3FirstBytes, deA3SecondBytes, enA3Bytes, enA7Bytes, deA995Bytes]) {
      expect(assertValidPng(bytes, { width: 1200, height: 630 })).toEqual({
        width: 1200,
        height: 630,
      });
    }

    // Deterministic for identical locale + roadId
    expect(Buffer.compare(deA3FirstBytes, deA3SecondBytes)).toBe(0);
    // Localized DE vs EN cards differ
    expect(Buffer.compare(deA3FirstBytes, enA3Bytes)).not.toBe(0);
    // Per-corridor A3 vs A7 and 3-digit A995 cards differ
    expect(Buffer.compare(enA3Bytes, enA7Bytes)).not.toBe(0);
    expect(Buffer.compare(deA3FirstBytes, deA995Bytes)).not.toBe(0);
  });

  it("calls notFound() for invalid locales, non-canonical road slugs, malformed IDs, and unknown motorway IDs without network fetches", async () => {
    const blockedFetch = vi.fn(() => {
      throw new Error("Unexpected external network fetch during invalid corridor OG lookup");
    });
    vi.stubGlobal("fetch", blockedFetch);

    const invalidCases = [
      { locale: "fr", roadId: "a3" },
      { locale: "es", roadId: "a7" },
      { locale: "de", roadId: "A3" },
      { locale: "en", roadId: "A7" },
      { locale: "de", roadId: "a%203" },
      { locale: "de", roadId: "%20a3" },
      { locale: "de", roadId: "a 3" },
      { locale: "de", roadId: " a3" },
      { locale: "de", roadId: "a3 " },
      { locale: "en", roadId: "a03" },
      { locale: "de", roadId: "invalid" },
      { locale: "en", roadId: "b2" },
      { locale: "en", roadId: "%E0%A4%A" },
      { locale: "en", roadId: "a999" },
      { locale: "de", roadId: "A999" },
    ];

    for (const params of invalidCases) {
      await expect(CorridorOpenGraphImage({ params: Promise.resolve(params) })).rejects.toThrow(
        NotFoundSignal,
      );
    }

    expect(notFoundMock).toHaveBeenCalledTimes(invalidCases.length);
    expect(blockedFetch).not.toHaveBeenCalled();
  });
});
