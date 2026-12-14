/**
 * RGBA images in memory: PNG decoding and encoding and comparing two images
 * and resampling (on `@swc/anyfiles-image`), cropping, and painting boxes.
 *
 * The codec calls are asynchronous: they run on libuv's thread pool, so a
 * full-page screenshot (hundreds of milliseconds to encode) never stalls the
 * event loop that carries the engine's messages, deadlines, and the runner's
 * IPC. A caller must not change an image's pixels while a call on it runs.
 */

import { createRequire } from 'node:module';
import type * as AnyfilesImage from '@swc/anyfiles-image';
import { InfrastructureError } from './errors.ts';

const ownRequire = createRequire(import.meta.url);

/** An RGBA image, 8 bits per channel, rows top to bottom. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** A box in image pixels. */
export interface ImageBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** `@swc/anyfiles-image`, loaded on the first PNG decoded, encoded, resized, or compared. */
let addon: typeof AnyfilesImage | undefined;

/**
 * `@swc/anyfiles-image`, loaded when the first PNG is decoded, encoded,
 * resized, or compared rather than when e2e loads, so a command or a test
 * that touches no screenshot (`--version`, `--help`, `doctor`) still runs
 * without its native binding. npm leaves that binding out with
 * `--omit=optional`, and from a lockfile written on another platform
 * (npm/cli#4828); the package publishes no binding for Linux on ppc64,
 * s390x, or riscv64. The error names the binding and the way back.
 */
function codec(): typeof AnyfilesImage {
  if (addon !== undefined) return addon;
  try {
    addon = ownRequire('@swc/anyfiles-image') as typeof AnyfilesImage;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    const platform = `${process.platform}-${process.arch}`;
    // napi-rs's loader says so when no platform package is installed.
    const fix = message.includes('Cannot find native binding')
      ? `its native binding for ${platform} (@swc/anyfiles-image-${platform}*) is not installed. npm skips it with --omit=optional, or when package-lock.json was written on another platform (npm/cli#4828): install again without --omit=optional, or delete package-lock.json and node_modules and run npm install. The package has no binding for Linux on ppc64, s390x, or riscv64`
      : `it could not be loaded (${message.split('\n', 1)[0]})`;
    throw new InfrastructureError('IMAGE_CODEC_UNAVAILABLE', `e2e reads and writes screenshots with @swc/anyfiles-image, and ${fix}`, { cause });
  }
  return addon;
}

/** Loads the native image codec eagerly, throwing `IMAGE_CODEC_UNAVAILABLE` when its binding is missing. */
export function requireImageCodec(): void {
  codec();
}

/** True when two byte buffers hold the exact same bytes. */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && Buffer.compare(a, b) === 0;
}

/** How every PNG is read: PNG only, the stored pixels, an EXIF orientation ignored (see `decodePng`). */
const PNG_INPUT = { formats: ['png'], orientation: 'ignore' } as const;

/**
 * Decodes PNG bytes to 8-bit RGBA: any color type, at 1 to 16 bits or with a
 * palette; throws on anything else. The pixels are the ones the file stores,
 * an EXIF orientation ignored, so they keep the size `IHDR` gives, the size
 * every coordinate on a screenshot is relative to.
 */
export async function decodePng(bytes: Uint8Array): Promise<RgbaImage> {
  const { width, height, data } = await codec().decode(bytes, PNG_INPUT);
  return { width, height, data: plain(data) };
}

/**
 * Encodes an image as PNG bytes, each row adaptively filtered. A pixel
 * buffer of the wrong length throws here, with the sizes, before it reaches
 * the addon.
 */
export async function encodePng(image: RgbaImage): Promise<Uint8Array> {
  if (image.data.length !== image.width * image.height * 4) {
    throw new Error(`a ${image.width}x${image.height} image is ${image.width * image.height * 4} bytes of RGBA, not ${image.data.length}`);
  }
  return plain(await codec().encode(image, { format: 'png', filter: 'adaptive' }));
}

/** A native buffer's bytes as a plain `Uint8Array`, whose `slice` copies where a `Buffer`'s shares memory. */
function plain(buffer: Buffer): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

/** A width and a height in pixels. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Decodes PNG bytes at the size `size` gives for the stored one, resampled
 * with a box filter: each channel of a target pixel is the mean of the
 * source pixels it covers, rounded half up. Decoding and resampling are one
 * call on the thread pool, so the event loop copies only the PNG bytes, not
 * the pixels.
 */
export async function decodePngResized(bytes: Uint8Array, size: (stored: ImageSize) => ImageSize, knownSize?: ImageSize): Promise<RgbaImage> {
  const loaded = codec();
  const stored = knownSize ?? await loaded.readImageInfo(bytes, { formats: ['png'] });
  const { width, height } = size(stored);
  if (width === stored.width && height === stored.height) return await decodePng(bytes);
  const resized = await loaded.resize(bytes, { width, height, filter: 'box', decode: PNG_INPUT });
  return { width: resized.width, height: resized.height, data: plain(resized.data) };
}

/** Decodes and crops PNG bytes to `box` in one thread-pool call, returning 8-bit RGBA without transferring the full image to JS. */
export async function cropPngToRgba(bytes: Uint8Array, box: ImageBox): Promise<RgbaImage> {
  const cropped = await codec().crop(bytes, box, { decode: PNG_INPUT });
  return { width: cropped.width, height: cropped.height, data: plain(cropped.data) };
}

/** Decodes, crops to `box`, and re-encodes PNG bytes in one thread-pool call without transferring raw pixels to JS. */
export async function cropPng(bytes: Uint8Array, box: ImageBox): Promise<Uint8Array> {
  return plain(await codec().crop(bytes, box, { decode: PNG_INPUT, output: { format: 'png', filter: 'adaptive' } }));
}

/**
 * PNG bytes resampled to `size` with the box filter of `decodePngResized`
 * and encoded again, each row adaptively filtered: decoding, resampling, and
 * encoding are one call on the thread pool. Undefined when the bytes are not
 * a PNG the codec can decode; any other failure throws.
 */
export async function resizePng(bytes: Uint8Array, size: ImageSize): Promise<Uint8Array | undefined> {
  try {
    return plain(await codec().resize(bytes, { ...size, filter: 'box', decode: PNG_INPUT, output: { format: 'png', filter: 'adaptive' } }));
  } catch (cause) {
    if (typeof cause === 'object' && cause !== null && 'code' in cause && UNDECODABLE.has(cause.code)) return undefined;
    throw cause;
  }
}

/** The codec's error codes for input it cannot decode, as opposed to a resize or an encode that failed. */
const UNDECODABLE: ReadonlySet<unknown> = new Set(['ERR_UNSUPPORTED_FORMAT', 'ERR_IMAGE_DECODE']);

/** The part of `box` inside the image, on whole pixels; undefined when none of it is. */
/** The part of `box` inside a viewport of `size`, in the viewport's units; undefined when none of it is. */
export function visiblePart(box: ImageBox, size: { readonly width: number; readonly height: number }): ImageBox | undefined {
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  const width = Math.min(size.width, box.x + box.width) - x;
  const height = Math.min(size.height, box.y + box.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

export function clipBox(image: Pick<RgbaImage, 'width' | 'height'>, box: ImageBox): ImageBox | undefined {
  const x0 = Math.max(0, Math.round(box.x));
  const y0 = Math.max(0, Math.round(box.y));
  const x1 = Math.min(image.width, Math.round(box.x + box.width));
  const y1 = Math.min(image.height, Math.round(box.y + box.height));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : undefined;
}

/** The pixels of a box already inside the image (see `clipBox`). */
export function cropImage(image: RgbaImage, box: ImageBox): RgbaImage {
  const data = new Uint8Array(box.width * box.height * 4);
  for (let row = 0; row < box.height; row += 1) {
    const from = ((box.y + row) * image.width + box.x) * 4;
    data.set(image.data.subarray(from, from + box.width * 4), row * box.width * 4);
  }
  return { width: box.width, height: box.height, data };
}

/** Paints each box, clipped to `image`, opaque in `color` in place. Call only on an image this caller owns. */
export function paintBoxes(image: RgbaImage, boxes: readonly ImageBox[], color: readonly [number, number, number]): RgbaImage {
  for (const box of boxes) {
    const clipped = clipBox(image, box);
    if (clipped === undefined) continue;
    // Copying one painted row down the box is about 20 times faster than setting each pixel.
    const row = new Uint8Array(clipped.width * 4).fill(255);
    for (let at = 0; at < row.length; at += 4) row.set(color, at);
    for (let y = clipped.y; y < clipped.y + clipped.height; y += 1) image.data.set(row, (y * image.width + clipped.x) * 4);
  }
  return image;
}

/** How far two images may differ and still match. */
export interface ImageTolerance {
  /** Per-pixel color distance, 0 to 1, below which two pixels are the same. */
  readonly threshold: number;
  readonly maxDiffPixels: number | undefined;
  readonly maxDiffPixelRatio: number | undefined;
}

/** What comparing two images found. */
export type ImageComparison =
  | { readonly kind: 'match'; readonly diffPixels: number }
  | { readonly kind: 'size'; readonly expected: ImageBox; readonly actual: ImageBox }
  | { readonly kind: 'pixels'; readonly diffPixels: number; readonly ratio: number };

/**
 * Compares `actual` against `expected`. They match when they have one size
 * and at most the tolerated number of pixels differ: `maxDiffPixels`, a
 * `maxDiffPixelRatio` share of the image, the smaller of the two when both are
 * set, and none when neither is. It only counts: a caller polling for a match
 * compares many times and draws the difference once, with `diffPng`.
 */
export async function compareImages(expected: RgbaImage, actual: RgbaImage, tolerance: ImageTolerance): Promise<ImageComparison> {
  if (expected.width !== actual.width || expected.height !== actual.height) {
    return {
      kind: 'size',
      expected: { x: 0, y: 0, width: expected.width, height: expected.height },
      actual: { x: 0, y: 0, width: actual.width, height: actual.height },
    };
  }
  const { width, height } = expected;
  const { diffPixels } = await codec().compareImages(expected, actual, { algorithm: 'pixelmatch8', threshold: tolerance.threshold });
  const total = width * height;
  const byRatio = tolerance.maxDiffPixelRatio === undefined ? undefined : total * tolerance.maxDiffPixelRatio;
  const allowed =
    tolerance.maxDiffPixels !== undefined && byRatio !== undefined
      ? Math.min(tolerance.maxDiffPixels, byRatio)
      : (tolerance.maxDiffPixels ?? byRatio ?? 0);
  if (diffPixels <= allowed) return { kind: 'match', diffPixels };
  return { kind: 'pixels', diffPixels, ratio: total === 0 ? 0 : diffPixels / total };
}

/**
 * The picture of how two images of one size differ, encoded directly as PNG
 * on the thread pool: `expected` faded, with every pixel `compareImages`
 * counts at `threshold` painted over it.
 */
export async function diffPng(expected: RgbaImage, actual: RgbaImage, threshold: number): Promise<Uint8Array> {
  const result = await codec().compareImages(expected, actual, {
    algorithm: 'pixelmatch8',
    threshold,
    diff: { format: 'png', filter: 'adaptive' },
  });
  return plain(result.diffEncoded);
}
