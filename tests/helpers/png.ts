export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const PNG_IHDR_MAGIC = 0x49484452; // "IHDR"
const MIN_PNG_HEADER_BYTES = 24; // 8-byte signature + 4-byte length + 4-byte "IHDR" + 4-byte width + 4-byte height

export interface PngDimensions {
  readonly width: number;
  readonly height: number;
}

export function readPngDimensions(bytes: Uint8Array): PngDimensions {
  if (bytes.byteLength <= MIN_PNG_HEADER_BYTES) {
    throw new Error(
      `Expected a PNG payload larger than ${MIN_PNG_HEADER_BYTES} bytes, got ${bytes.byteLength} bytes`,
    );
  }

  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (bytes[index] !== PNG_SIGNATURE[index]) {
      throw new Error(`Invalid PNG signature at byte offset ${index}`);
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ihdrMagic = view.getUint32(12, false);
  if (ihdrMagic !== PNG_IHDR_MAGIC) {
    const chunkTag = String.fromCharCode(
      (ihdrMagic >>> 24) & 0xff,
      (ihdrMagic >>> 16) & 0xff,
      (ihdrMagic >>> 8) & 0xff,
      ihdrMagic & 0xff,
    );
    throw new Error(`Expected PNG IHDR chunk at byte offset 12, got "${chunkTag}"`);
  }

  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  };
}

export function assertValidPng(bytes: Uint8Array, expected: PngDimensions): PngDimensions {
  const actual = readPngDimensions(bytes);
  if (actual.width !== expected.width || actual.height !== expected.height) {
    throw new Error(
      `Expected PNG dimensions ${expected.width}x${expected.height}, got ${actual.width}x${actual.height}`,
    );
  }
  return actual;
}
