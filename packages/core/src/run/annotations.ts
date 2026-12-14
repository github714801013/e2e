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
import { annotationHtml, fallbackAnnotate, imageBox, type PlacedAnnotation } from '../internal/annotation-layout.ts';
import { errorMessage, TestError } from '../internal/errors.ts';
import { decodePng, encodePng, type RgbaImage } from '../internal/image.ts';
import { isPlainObject, rejectUnknownOptions } from '../internal/options.ts';
import { isNodeVisible, type LocatorEngine } from '../locator/engine.ts';
import { locatorInternals } from '../locator/screen.ts';
import type { AppScreenshotOptions, Locator, ScreenshotAnnotation } from '../types.ts';
import { requireScreenshot } from './artifacts.ts';

/** 单个批注定位的预算：批注不该像动作一样等很久，定位不到就跳过。 */
const RESOLVE_TIMEOUT_MS = 2_000;
/** 无头 Chromium 一次渲染的上限。 */
const BROWSER_TIMEOUT_MS = 10_000;

/** 一条已经解析成定位表达式的批注：会话工具把 `locate` 的 JSON 语法解析后从这里进入同一套合成器。 */
export interface ExpressionAnnotation {
  readonly label: string;
  readonly expression: LocatorExpression;
}

/** 视口 CSS 像素矩形。 */
interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 校验并取出 `app.screenshot` 的批注；没有 options 或没有 annotations 时返回 undefined。 */
export function screenshotAnnotations(options: AppScreenshotOptions | undefined): readonly ScreenshotAnnotation[] | undefined {
  if (options === undefined) return undefined;
  rejectUnknownOptions('app.screenshot', options, ['annotations', 'fullPage', 'clip']);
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
function findChromiumIn(root: string): string | undefined {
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
  return undefined;
}

/**
 * 发现无头 Chromium：先看 `PLAYWRIGHT_BROWSERS_PATH`（非空且非 `0`），
 * 找不到再用平台默认缓存；`0` 表示随包安装，这里不扫描，直接用平台缓存。
 */
function findChromium(): string | undefined {
  const configured = process.env['PLAYWRIGHT_BROWSERS_PATH'];
  if (configured !== undefined && configured !== '' && configured !== '0') {
    const found = findChromiumIn(configured);
    if (found !== undefined) return found;
  }
  return findChromiumIn(playwrightBrowsersRoot());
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
    const rendered = await decodePng(bytes);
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
  const screenshot = requireScreenshot(engine.session.artifacts, 'app.screenshot()');
  for (let attempt = 0; ; attempt += 1) {
    const before = await resolveRound(engine, targets);
    const relative = await screenshot(label, engine.operation());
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
    const image = await decodePng(png);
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
    writeFileSync(path.join(artifactsDir, relative), await encodePng(fallbackAnnotate(image, placed, scale)));
  } catch (cause) {
    warn(`app.screenshot(): annotations were not drawn: ${errorMessage(cause)}`);
  }
  return relative;
}
