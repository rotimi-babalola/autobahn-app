import { afterEach, describe, expect, it, vi } from "vitest";
import OpenGraphImage, { alt, contentType, size } from "@/app/opengraph-image";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ihdrType = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (ihdrType !== "IHDR") {
    throw new Error(`Expected PNG IHDR chunk at byte offset 12, got ${ihdrType}`);
  }
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  };
}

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

    expect(blockedFetch).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^image\/png\b/i);

    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(PNG_SIGNATURE.length + 16);
    expect(Array.from(bytes.slice(0, PNG_SIGNATURE.length))).toEqual([...PNG_SIGNATURE]);
    expect(readPngDimensions(bytes)).toEqual({ width: 1200, height: 630 });
  });
});
