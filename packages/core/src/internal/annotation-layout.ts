/**
 * 截图批注的布局与绘制：视口矩形到图像像素的换算、标签版式（折行、截断、框内放置）、
 * 交给无头 Chromium 的合成 HTML，以及无浏览器时的纯 JS 红框与序号兜底。
 *
 * 捕获流程（定位、截图、重拍）在 `run/annotations.ts`，本模块只做几何与像素。
 */

import type { ViewportSize } from '../engine/surface.ts';
import { clipBox, paintBoxes, visiblePart, type ImageBox, type RgbaImage } from './image.ts';

/** 标签字号，按图像缩放换算。 */
const LABEL_FONT_SIZE = 20;
/** 红框与标签底色。 */
const ACCENT = [224, 0, 0] as const;

/** 一条已经换算到图像像素、并裁剪到图像边界的批注；`text` 不带序号。 */
export interface PlacedAnnotation {
  readonly text: string;
  readonly box: ImageBox;
}

/** 标签在图像里的最终版式。 */
export interface LabelLayout {
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fontSize: number;
  readonly lineHeight: number;
}

/** 图像的像素尺寸。 */
interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * 把一个视口矩形换算到图像像素，并按图像边界裁剪；完全在视口外或图像外时返回 undefined。
 * 缩放沿用 `locator.screenshot` 的口径：图像宽度 / 视口宽度。
 */
export function imageBox(rect: ImageBox, viewport: ViewportSize, image: Size): ImageBox | undefined {
  if (viewport.width <= 0 || image.width <= 0) return undefined;
  const part = visiblePart(rect, viewport);
  if (part === undefined) return undefined;
  const scale = image.width / viewport.width;
  return clipBox(image, { x: part.x * scale, y: part.y * scale, width: part.width * scale, height: part.height * scale });
}

/** 单个字符的估算宽度：中日韩等全角字符按一个字号，其余按窄字符处理。 */
function charWidth(char: string, fontSize: number): number {
  const code = char.codePointAt(0) ?? 0;
  const wide =
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    code >= 0x20000;
  return wide ? fontSize : fontSize * 0.55;
}

/** 一行文字的估算宽度。 */
function lineWidth(line: string, fontSize: number): number {
  let width = 0;
  for (const char of line) width += charWidth(char, fontSize);
  return width;
}

/** 按最大宽度折行；单个字符本身超宽时也占一行。 */
function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const lines: string[] = [];
  let line = '';
  let width = 0;
  for (const char of text) {
    const next = charWidth(char, fontSize);
    if (line !== '' && width + next > maxWidth) {
      lines.push(line);
      line = char;
      width = next;
    } else {
      line += char;
      width += next;
    }
  }
  if (line !== '') lines.push(line);
  return lines.length === 0 ? [''] : lines;
}

/** 在最后一行的宽度内截断并加省略号。 */
function ellipsize(line: string, maxWidth: number, fontSize: number): string {
  const chars = [...line];
  const dots = charWidth('…', fontSize);
  while (chars.length > 0 && lineWidth(chars.join(''), fontSize) + dots > maxWidth) chars.pop();
  return `${chars.join('')}…`;
}

/** 按框宽折行，优先画在框上方、放不下时画在框下方或框内，框内仍放不下则在底部截断的标签版式。 */
export function layoutLabel(text: string, box: ImageBox, image: Size, scale: number): LabelLayout {
  const fontSize = Math.max(1, Math.round(LABEL_FONT_SIZE * scale));
  // 行高与字号一致，框较矮时仍能放下一行完整标签。
  const lineHeight = fontSize;
  const maxWidth = Math.min(box.width, image.width);
  if (maxWidth <= 0 || box.height <= 0) {
    return { lines: [], x: box.x, y: box.y, width: 0, height: 0, fontSize, lineHeight };
  }
  const wrapped = wrapText(text, maxWidth, fontSize);
  const textWidth = Math.max(1, Math.min(maxWidth, Math.max(...wrapped.map((line) => lineWidth(line, fontSize)))));
  const x = Math.min(Math.max(0, box.x + (box.width - textWidth) / 2), Math.max(0, image.width - textWidth));
  const fullHeight = wrapped.length * lineHeight;
  let lines = wrapped;
  let y: number;
  if (box.y >= fullHeight) {
    // 框上方放得下整个标签。
    y = box.y - fullHeight;
  } else if (image.height - (box.y + box.height) >= fullHeight) {
    // 框下方放得下整个标签。
    y = box.y + box.height;
  } else {
    // 画进框内，按框高与图像底边截断。
    const room = Math.min(box.height, image.height - box.y);
    const fit = Math.max(0, Math.floor(room / lineHeight));
    if (fit === 0) {
      return { lines: [], x, y: box.y, width: textWidth, height: 0, fontSize, lineHeight };
    }
    if (fit < wrapped.length) {
      lines = wrapped.slice(0, fit);
      lines[lines.length - 1] = ellipsize(lines[lines.length - 1]!, textWidth, fontSize);
    }
    y = box.y;
  }
  return { lines, x, y, width: textWidth, height: lines.length * lineHeight, fontSize, lineHeight };
}

/** 转义标签文字里的 HTML 特殊字符。 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** 生成交给无头 Chromium 的临时 HTML：原图 1:1 铺底，红框与按版式排好的标签覆盖在上面。 */
export function annotationHtml(png: Uint8Array, image: Size, annotations: readonly PlacedAnnotation[], scale: number): string {
  const border = Math.max(2, Math.round(2 * scale));
  const layers: string[] = [];
  annotations.forEach((annotation, index) => {
    const { box } = annotation;
    layers.push(
      `<div class="box" style="left:${String(box.x)}px;top:${String(box.y)}px;width:${String(box.width)}px;height:${String(box.height)}px;border-width:${String(border)}px"></div>`,
    );
    const layout = layoutLabel(`${String(index + 1)}. ${annotation.text}`, box, image, scale);
    if (layout.lines.length === 0) return;
    const lines = layout.lines.map((line) => `<div class="line">${escapeHtml(line)}</div>`).join('');
    layers.push(
      `<div class="tag" style="left:${String(layout.x)}px;top:${String(layout.y)}px;width:${String(layout.width)}px;height:${String(layout.height)}px;font-size:${String(layout.fontSize)}px;line-height:${String(layout.lineHeight)}px">${lines}</div>`,
    );
  });
  const source = Buffer.from(png).toString('base64');
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;background:#fff;overflow:hidden}
#shot{position:absolute;left:0;top:0;display:block}
.box{position:absolute;box-sizing:border-box;border-style:solid;border-color:#e00000}
.tag{position:absolute;box-sizing:border-box;background:#e00000;color:#fff;font-weight:700;overflow:hidden;white-space:pre;font-family:-apple-system,"Segoe UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Noto Sans SC",sans-serif}
.line{text-align:center}
</style></head>
<body>
<img id="shot" src="data:image/png;base64,${source}" style="width:${String(image.width)}px;height:${String(image.height)}px">
${layers.join('\n')}
</body>
</html>
`;
}

/** 3×5 的数字点阵，按行拼接。 */
const DIGITS: readonly string[] = [
  '111101101101111',
  '010110010010111',
  '111001111100111',
  '111001111001111',
  '101101111001001',
  '111100111001111',
  '111100111101111',
  '111001001001001',
  '111101111101111',
  '111101111001111',
];

/** 一个序号在图像里占的像素块。 */
function digitBoxes(number: number, x: number, y: number, pixel: number): ImageBox[] {
  const boxes: ImageBox[] = [];
  let cursor = x;
  for (const char of String(number)) {
    const glyph = DIGITS[Number(char)] ?? DIGITS[0]!;
    for (let row = 0; row < 5; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        if (glyph[row * 3 + column] === '1') {
          boxes.push({ x: cursor + column * pixel, y: y + row * pixel, width: pixel, height: pixel });
        }
      }
    }
    cursor += 4 * pixel;
  }
  return boxes;
}

/** 纯 JS 兜底：在原图上画红框和 1..N 序号，不渲染文字，也不依赖浏览器。 */
export function fallbackAnnotate(image: RgbaImage, annotations: readonly PlacedAnnotation[], scale: number): RgbaImage {
  const border = Math.max(1, Math.round(2 * scale));
  const pixel = Math.max(1, Math.round(scale));
  const boxes: ImageBox[] = [];
  annotations.forEach((annotation, index) => {
    const { x, y, width, height } = annotation.box;
    boxes.push(
      { x, y, width, height: border },
      { x, y: y + height - border, width, height: border },
      { x, y, width: border, height },
      { x: x + width - border, y, width: border, height },
    );
    const digitHeight = 5 * pixel;
    const above = y - digitHeight - pixel >= 0;
    boxes.push(
      ...digitBoxes(
        index + 1,
        x + border + pixel,
        above ? y - digitHeight - pixel : y + border + pixel,
        pixel,
      ),
    );
  });
  // 官方 `paintBoxes` 就地改写；批注器不拥有调用方的图像，先复制一份再画。
  return paintBoxes({ width: image.width, height: image.height, data: new Uint8Array(image.data) }, boxes, ACCENT);
}
