/**
 * `app.screenshot` 的批注合成：把 Locator 解析到视口矩形，换算成图像像素，再用无头 Chromium
 * 渲染红框、序号与中文标签；找不到浏览器或渲染失败时，退化为纯 JS 画红框和序号。
 *
 * 合成只改写截图文件，不碰被测页面；任何单个批注的定位失败都只跳过该批注并告警。
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LocatorExpression, ViewportSize } from '../engine/surface.ts';
import { errorMessage, TestError } from '../internal/errors.ts';
import { clipBox, decodePng, encodePng, fillBoxes, type ImageBox, type RgbaImage } from '../internal/image.ts';
import { isPlainObject, rejectUnknownOptions } from '../internal/options.ts';
import { isNodeVisible, type LocatorEngine } from '../locator/engine.ts';
import { locatorInternals } from '../locator/screen.ts';
import type { AppScreenshotOptions, Locator, ScreenshotAnnotation } from '../types.ts';

/** 单个批注定位的预算：批注不该像动作一样等很久，定位不到就跳过。 */
const RESOLVE_TIMEOUT_MS = 2_000;
/** 无头 Chromium 一次渲染的上限。 */
const BROWSER_TIMEOUT_MS = 10_000;
/** 标签字号，按图像缩放换算。 */
const LABEL_FONT_SIZE = 14;
/** 红框与标签底色。 */
const ACCENT = [224, 0, 0] as const;

/** 一条已经换算到图像像素、并裁剪到图像边界的批注；`text` 不带序号。 */
export interface PlacedAnnotation {
  readonly text: string;
  readonly box: ImageBox;
}

/** 一条已经解析成定位表达式的批注：会话工具把 `locate` 的 JSON 语法解析后从这里进入同一套合成器。 */
export interface ExpressionAnnotation {
  readonly label: string;
  readonly expression: LocatorExpression;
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

/** 视口 CSS 像素矩形。 */
interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 图像的像素尺寸。 */
interface Size {
  readonly width: number;
  readonly height: number;
}

/** 校验并取出 `app.screenshot` 的批注；没有 options 或没有 annotations 时返回 undefined。 */
export function screenshotAnnotations(options: AppScreenshotOptions | undefined): readonly ScreenshotAnnotation[] | undefined {
  if (options === undefined) return undefined;
  rejectUnknownOptions('app.screenshot', options, ['annotations']);
  const annotations: unknown = options.annotations;
  if (annotations === undefined) return undefined;
  if (!Array.isArray(annotations)) {
    throw new TestError('INVALID_ARGUMENT', 'app.screenshot annotations must be an array of { target, label }');
  }
  return annotations.map((entry, index) => {
    const where = `app.screenshot annotation ${String(index + 1)}`;
    if (!isPlainObject(entry)) {
      throw new TestError('INVALID_ARGUMENT', `${where} must be a plain object with target and label`);
    }
    rejectUnknownOptions(where, entry, ['target', 'label']);
    if (typeof entry['label'] !== 'string' || entry['label'].trim() === '') {
      throw new TestError('INVALID_ARGUMENT', `${where} label must be a non-empty string`);
    }
    if (typeof entry['target'] !== 'object' || entry['target'] === null) {
      throw new TestError('INVALID_ARGUMENT', `${where} target must be a locator`);
    }
    return { target: entry['target'] as Locator, label: entry['label'] };
  });
}

/**
 * 把一个视口矩形换算到图像像素，并按图像边界裁剪；完全在视口外或图像外时返回 undefined。
 * 缩放沿用 `locator.screenshot` 的口径：图像宽度 / 视口宽度。
 */
export function imageBox(rect: Rect, viewport: ViewportSize, image: Size): ImageBox | undefined {
  if (viewport.width <= 0 || image.width <= 0) return undefined;
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  const width = Math.min(viewport.width, rect.x + rect.width) - x;
  const height = Math.min(viewport.height, rect.y + rect.height) - y;
  if (width <= 0 || height <= 0) return undefined;
  const scale = image.width / viewport.width;
  return clipBox(image, { x: x * scale, y: y * scale, width: width * scale, height: height * scale });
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

/** 按框宽折行、优先画在框上方、放不下则画进框内并在底部截断的标签版式。 */
export function layoutLabel(text: string, box: ImageBox, image: Size, scale: number): LabelLayout {
  const fontSize = Math.max(1, Math.round(LABEL_FONT_SIZE * scale));
  const lineHeight = Math.max(fontSize, Math.round(fontSize * 1.25));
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
.tag{position:absolute;box-sizing:border-box;background:#e00000;color:#fff;overflow:hidden;white-space:pre;font-family:-apple-system,"Segoe UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Noto Sans SC",sans-serif}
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
  return fillBoxes(image, boxes, ACCENT);
}

/** Playwright 在平台上的默认浏览器缓存目录。 */
function playwrightBrowsersRoot(): string {
  if (process.platform === 'win32') {
    return path.join(process.env['LOCALAPPDATA'] ?? path.join(homedir(), 'AppData', 'Local'), 'ms-playwright');
  }
  if (process.platform === 'darwin') return path.join(homedir(), 'Library', 'Caches', 'ms-playwright');
  return path.join(process.env['XDG_CACHE_HOME'] ?? path.join(homedir(), '.cache'), 'ms-playwright');
}

/** 平台相关的 Chromium 可执行文件相对路径。 */
function executablePaths(shell: boolean): readonly string[] {
  if (process.platform === 'win32') {
    return shell
      ? ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-headless-shell-win/chrome-headless-shell.exe']
      : ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe'];
  }
  if (process.platform === 'darwin') {
    return shell
      ? ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell']
      : [
          'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
          'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium',
          'chrome-mac-x64/Chromium.app/Contents/MacOS/Chromium',
        ];
  }
  return shell
    ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-headless-shell-linux/chrome-headless-shell']
    : ['chrome-linux64/chrome', 'chrome-linux/chrome'];
}

/** 一个缓存目录下的浏览器条目，修订号越大越新，同一修订号优先 headless shell。 */
interface BrowserEntry {
  readonly root: string;
  readonly revision: number;
  readonly shell: boolean;
}

/** 缓存目录下的 `chromium-*` 与 `chromium_headless_shell-*`，按新旧排序。 */
function browserEntries(root: string): BrowserEntry[] {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  const entries: BrowserEntry[] = [];
  for (const name of names) {
    const shell = /^chromium_headless_shell-(\d+)$/.exec(name);
    const explicit = /^chromium-(\d+)$/.exec(name);
    if (shell === null && explicit === null) continue;
    const match = shell ?? explicit!;
    entries.push({ root: path.join(root, match[0]), revision: Number(match[1]), shell: shell !== null });
  }
  return entries.toSorted((a, b) => b.revision - a.revision || Number(b.shell) - Number(a.shell));
}

/** 在给定的缓存目录里找一个 Chromium；找不到返回 undefined。 */
function findChromiumIn(roots: readonly string[]): string | undefined {
  for (const root of roots) {
    for (const entry of browserEntries(root)) {
      for (const relative of executablePaths(entry.shell)) {
        const candidate = path.join(entry.root, relative);
        try {
          if (statSync(candidate).isFile()) return candidate;
        } catch {
          // 该布局不存在，继续下一个候选。
        }
      }
    }
  }
  return undefined;
}

/**
 * 发现无头 Chromium。按 Playwright 的约定：显式设置了 `PLAYWRIGHT_BROWSERS_PATH`
 * 就只在该目录找（`0` 表示随包安装，这里不扫描），否则用平台默认缓存。
 */
function findChromium(): string | undefined {
  const configured = process.env['PLAYWRIGHT_BROWSERS_PATH'];
  const root = configured !== undefined && configured !== '' && configured !== '0' ? configured : playwrightBrowsersRoot();
  return findChromiumIn([root]);
}

/** 启动一个进程并在超时后杀掉；退出码为 0 时算成功。 */
function runProcess(executable: string, args: readonly string[], timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const child = spawn(executable, [...args], { stdio: 'ignore', windowsHide: true });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(false);
    }, timeoutMs);
    child.once('error', () => finish(false));
    child.once('exit', (code) => finish(code === 0));
  });
}

/** 用无头 Chromium 渲染 HTML 并覆盖原图；尺寸不符或进程失败时返回 false。 */
async function chromiumAnnotate(
  executable: string,
  file: string,
  annotations: readonly PlacedAnnotation[],
  image: RgbaImage,
  png: Uint8Array,
  scale: number,
): Promise<boolean> {
  const directory = mkdtempSync(path.join(tmpdir(), 'e2e-annotations-'));
  try {
    const html = path.join(directory, 'annotations.html');
    const output = path.join(directory, 'annotated.png');
    writeFileSync(html, annotationHtml(png, image, annotations, scale));
    const ok = await runProcess(
      executable,
      [
        '--headless',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        `--user-data-dir=${path.join(directory, 'profile')}`,
        `--screenshot=${output}`,
        `--window-size=${String(image.width)},${String(image.height)}`,
        pathToFileURL(html).href,
      ],
      BROWSER_TIMEOUT_MS,
    );
    if (!ok || !existsSync(output)) return false;
    const bytes = readFileSync(output);
    const rendered = decodePng(bytes);
    if (rendered.width !== image.width || rendered.height !== image.height) return false;
    writeFileSync(file, bytes);
    return true;
  } catch {
    return false;
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/** 批注的一个定位目标：表达式，或一开始就注定的跳过原因。 */
interface AnnotationTarget {
  readonly label: string;
  readonly expression?: LocatorExpression;
  readonly error?: string;
}

/** 一轮定位：视口，以及每个批注当时的矩形或失败原因。 */
interface Resolution {
  readonly viewport?: ViewportSize;
  readonly viewportError?: string;
  readonly reads: readonly { readonly rect?: Rect; readonly error?: string }[];
}

/** 解析每个批注的 Locator，只接受本会话屏幕创建的定位器。 */
function targetsOf(engine: LocatorEngine, annotations: readonly ScreenshotAnnotation[]): AnnotationTarget[] {
  return annotations.map((annotation) => {
    const internals = locatorInternals(annotation.target);
    if (internals === undefined || internals.context.engine.session !== engine.session) {
      return { label: annotation.label, error: 'the target is not a locator from this screen' };
    }
    return { label: annotation.label, expression: internals.expression };
  });
}

/** 立即解析所有批注与视口；单个批注失败只记录原因。 */
async function resolveRound(engine: LocatorEngine, targets: readonly AnnotationTarget[]): Promise<Resolution> {
  let viewport: ViewportSize | undefined;
  let viewportError: string | undefined;
  try {
    viewport = (await engine.session.observe(engine.operation(RESOLVE_TIMEOUT_MS))).viewport;
  } catch (cause) {
    if (engine.signal.aborted) throw cause;
    viewportError = errorMessage(cause);
  }
  const reads: { rect?: Rect; error?: string }[] = [];
  for (const target of targets) {
    if (target.error !== undefined) {
      reads.push({ error: target.error });
      continue;
    }
    try {
      const deadline = engine.deadline(RESOLVE_TIMEOUT_MS);
      const { node } = await engine.tryRead(target.expression!, engine.reads(deadline), 'empty');
      if (!isNodeVisible(node) || node.rect === undefined) {
        reads.push({ error: 'the target matched no visible node with a bounding box' });
      } else {
        reads.push({ rect: node.rect });
      }
    } catch (cause) {
      if (engine.signal.aborted) throw cause;
      reads.push({ error: errorMessage(cause) });
    }
  }
  return {
    ...(viewport === undefined ? {} : { viewport }),
    ...(viewportError === undefined ? {} : { viewportError }),
    reads,
  };
}

/** 两次定位是否给出同一个视口与同一组矩形；定位失败不算移动。 */
function isStable(before: Resolution, after: Resolution): boolean {
  if (before.viewport === undefined || after.viewport === undefined) return true;
  if (before.viewport.width !== after.viewport.width || before.viewport.height !== after.viewport.height) return false;
  return before.reads.every((read, index) => {
    const other = after.reads[index]!;
    return read.rect === undefined || other.rect === undefined || sameRect(read.rect, other.rect);
  });
}

/** 两个矩形是否完全相同。 */
function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** 默认的告警出口：与既有 `app.screenshot` 行为一致，写到 stderr。 */
function defaultWarn(message: string): void {
  console.warn(`[e2e] ${message}`);
}

/** 带批注截图：先定位、拍照、再定位，矩形移动时重拍一次；合成失败不影响截图本身。 */
export async function captureAnnotated(
  engine: LocatorEngine,
  artifactsDir: string,
  label: string | undefined,
  annotations: readonly ScreenshotAnnotation[],
): Promise<string> {
  return captureTargets(engine, artifactsDir, label, targetsOf(engine, annotations), defaultWarn);
}

/**
 * 带批注截图，目标已经解析成定位表达式：会话工具先按 `locate` 的语法解析，再从这里进入同一套合成器。
 * `warn` 收到每条被跳过的批注。
 */
export async function captureAnnotatedTargets(
  engine: LocatorEngine,
  artifactsDir: string,
  label: string | undefined,
  annotations: readonly ExpressionAnnotation[],
  warn: (message: string) => void,
): Promise<string> {
  return captureTargets(engine, artifactsDir, label, annotations, warn);
}

/** 两个入口共用的截图与合成；`targets` 里带 `error` 的条目不定位，直接跳过。 */
async function captureTargets(
  engine: LocatorEngine,
  artifactsDir: string,
  label: string | undefined,
  targets: readonly AnnotationTarget[],
  warn: (message: string) => void,
): Promise<string> {
  let round: { readonly relative: string; readonly before: Resolution; readonly after: Resolution } | undefined;
  for (let attempt = 0; ; attempt += 1) {
    const before = await resolveRound(engine, targets);
    const relative = await engine.session.artifacts.screenshot(label, engine.operation());
    const after = await resolveRound(engine, targets);
    round = { relative, before, after };
    if (isStable(before, after) || attempt === 1) break;
    // 第一轮不稳定：丢掉这张，用同一标签再拍一次。
    rmSync(path.join(artifactsDir, relative), { force: true });
  }
  const { relative, before, after } = round!;
  try {
    const viewport = after.viewport;
    if (viewport === undefined || viewport.width <= 0) {
      warn(`app.screenshot(): annotations were skipped: the viewport could not be read (${after.viewportError ?? 'unknown reason'})`);
      return relative;
    }
    if (before.viewport === undefined || before.viewport.width !== viewport.width || before.viewport.height !== viewport.height) {
      warn('app.screenshot(): annotations were skipped: the viewport changed while the screenshot was taken');
      return relative;
    }
    const png = readFileSync(path.join(artifactsDir, relative));
    const image = decodePng(png);
    const scale = image.width / viewport.width;
    if (!Number.isFinite(scale) || scale <= 0) {
      warn('app.screenshot(): annotations were skipped: the screenshot has no readable pixel density');
      return relative;
    }
    const placed: PlacedAnnotation[] = [];
    targets.forEach((annotation, index) => {
      const first = before.reads[index]!;
      const second = after.reads[index]!;
      if (second.error !== undefined) {
        warn(`app.screenshot(): annotation ${String(index + 1)} ("${annotation.label}") was skipped: ${second.error}`);
        return;
      }
      if (first.error !== undefined || first.rect === undefined || second.rect === undefined || !sameRect(first.rect, second.rect)) {
        warn(
          `app.screenshot(): annotation ${String(index + 1)} ("${annotation.label}") was skipped: the target did not keep its box while the screenshot was taken`,
        );
        return;
      }
      const box = imageBox(second.rect, viewport, image);
      if (box === undefined) {
        warn(`app.screenshot(): annotation ${String(index + 1)} ("${annotation.label}") was skipped: the target is outside the viewport`);
        return;
      }
      placed.push({ text: annotation.label, box });
    });
    if (placed.length === 0) return relative;
    const executable = findChromium();
    if (executable !== undefined && (await chromiumAnnotate(executable, path.join(artifactsDir, relative), placed, image, png, scale))) {
      return relative;
    }
    warn(
      executable === undefined
        ? 'app.screenshot(): no headless Chromium was found, so the annotations were drawn as red boxes and numbers without labels'
        : 'app.screenshot(): headless Chromium could not render the annotations, so they were drawn as red boxes and numbers without labels',
    );
    writeFileSync(path.join(artifactsDir, relative), encodePng(fallbackAnnotate(image, placed, scale)));
  } catch (cause) {
    warn(`app.screenshot(): annotations were not drawn: ${errorMessage(cause)}`);
  }
  return relative;
}
