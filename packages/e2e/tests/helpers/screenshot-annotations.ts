/** Assertions shared by the suites that drive the session `screenshot` tool with annotations. */

/** The pixels an annotation draws in its accent red (#e00000), antialiasing allowed. */
export function annotationPixels(image: { readonly data: Uint8Array }): number {
  let count = 0;
  for (let at = 0; at < image.data.length; at += 4) {
    if (image.data[at]! > 160 && image.data[at + 1]! < 80 && image.data[at + 2]! < 80) count += 1;
  }
  return count;
}

/** The absolute path a `Saved to <path>` screenshot result names. */
export function savedScreenshotPath(text: string): string {
  const file = /^Saved to (.+)$/m.exec(text)?.[1];
  if (file === undefined) throw new Error(`no saved screenshot path in: ${text}`);
  return file;
}
