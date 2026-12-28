import { afterEach, describe, expect, it, vi } from "vitest";
import OpenGraphImage, { alt, contentType, size } from "@/app/opengraph-image";
import { assertValidPng } from "../../helpers/png";

describe("Open Graph image route contract (src/app/opengraph-image.tsx)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exports exact 1200x630 dimensions, image/png content type, and descriptive alt text", () => {
    expect(size).toEqual({ width: 1200, height: 630 });
    expect(contentType).toBe("image/png");
    expect(typeof alt).toBe("string");
    expect(alt.trim().length).toBeGreaterThan(20);
    expect(alt).toContain("Autobahn Co-Pilot");
  });

  it("renders a valid 1200x630 PNG offline with zero external network fetches", async () => {
    const blockedFetch = vi.fn(() => {
      throw new Error("Unexpected external network fetch during Open Graph image rendering");
    });
    vi.stubGlobal("fetch", blockedFetch);

    const response = await OpenGraphImage();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^image\/png\b/i);

    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(blockedFetch).not.toHaveBeenCalled();
    expect(assertValidPng(bytes, { width: 1200, height: 630 })).toEqual({
      width: 1200,
      height: 630,
    });
  });
});
