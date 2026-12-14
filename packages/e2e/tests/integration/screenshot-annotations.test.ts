/**
 * `app.screenshot(label, { annotations })` 在真实 web 引擎上的行为：红框、编号标签、跳过与降级、
 * 以及不传批注时的兼容性。
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { imageBox, layoutLabel } from '@e2e-dev/core/lib/internal/annotation-layout';
import { decodePng, type RgbaImage } from '@e2e-dev/core/lib/internal/image';
import { startFixtureApp, type FixtureApp } from '../helpers/fixture-app.ts';
import {
  createProject,
  resultByTitle,
  runExisting,
  type FixtureProject,
  type RunOutcome,
} from '../helpers/run-project.ts';

const VIEWPORT = { width: 1280, height: 720 };
const SUITE = `import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';

const out = process.env.SCREENSHOT_ANNOTATIONS_OUT;

test('annotates one target', async ({ app, screen }) => {
  await app.open('/about');
  const heading = screen.getByRole('heading', { name: 'About' });
  const rect = await heading.boundingBox();
  const file = await app.screenshot('one', { annotations: [{ target: heading, label: '标题可见' }] });
  writeFileSync(join(out, 'one.json'), JSON.stringify({ file, rect }));
});

test('annotates several targets', async ({ app, screen }) => {
  await app.open('/about');
  const heading = screen.getByRole('heading', { name: 'About' });
  const link = screen.getByRole('link', { name: 'Home' });
  const rects = [await heading.boundingBox(), await link.boundingBox()];
  const file = await app.screenshot('several', {
    annotations: [
      { target: heading, label: '标题' },
      { target: link, label: '返回首页' },
    ],
  });
  writeFileSync(join(out, 'several.json'), JSON.stringify({ file, rects }));
});

test('wraps a long label', async ({ app, screen }) => {
  await app.open('/');
  const button = screen.getByRole('button', { name: 'Increment' });
  const rect = await button.boundingBox();
  const label = '计数按钮必须可见并且数值只会增加一次';
  const file = await app.screenshot('wrap', { annotations: [{ target: button, label }] });
  writeFileSync(join(out, 'wrap.json'), JSON.stringify({ file, rect, label }));
});

test('skips annotations that cannot be resolved', async ({ app, screen }) => {
  await app.open('/');
  const valid = screen.getByRole('heading', { name: 'Home' });
  const rect = await valid.boundingBox();
  const file = await app.screenshot('skips', {
    annotations: [
      { target: screen.getByTestId('missing-target'), label: '不存在' },
      { target: screen.getByTestId('item'), label: '多匹配' },
      { target: valid, label: '有效标题' },
    ],
  });
  writeFileSync(join(out, 'skips.json'), JSON.stringify({ file, rect }));
});

test('skips a target outside the viewport', async ({ app, screen }) => {
  await app.open('/smooth-scroll');
  const valid = screen.getByRole('heading', { name: 'Smooth scroll' });
  const rect = await valid.boundingBox();
  const file = await app.screenshot('outside', {
    annotations: [
      { target: screen.getByRole('listitem').nth(100), label: '视口外' },
      { target: valid, label: '有效标题' },
    ],
  });
  writeFileSync(join(out, 'outside.json'), JSON.stringify({ file, rect }));
});

test('clips a partly visible target', async ({ app, screen, browser }) => {
  await app.open('/smooth-scroll');
  const docTop = await browser.evaluate(() => document.querySelector('li').getBoundingClientRect().top + window.scrollY);
  await browser.evaluate((top) => window.scrollTo(0, top + 30), docTop);
  const row = screen.getByRole('listitem').first();
  const rect = await row.boundingBox();
  const file = await app.screenshot('partial', { annotations: [{ target: row, label: '部分可见' }] });
  writeFileSync(join(out, 'partial.json'), JSON.stringify({ file, rect }));
});

test('leaves the page unchanged', async ({ app, screen, browser }) => {
  await app.open('/about');
  const heading = screen.getByRole('heading', { name: 'About' });
  const before = await browser.evaluate(() => document.documentElement.outerHTML);
  await app.screenshot('side-effects', { annotations: [{ target: heading, label: '标题' }] });
  const after = await browser.evaluate(() => document.documentElement.outerHTML);
  writeFileSync(join(out, 'side-effects.json'), JSON.stringify({ unchanged: before === after }));
});

test('keeps screenshots without annotations unchanged', async ({ app }) => {
  await app.open('/about');
  const plain = await app.screenshot('plain');
  const empty = await app.screenshot('empty', { annotations: [] });
  writeFileSync(join(out, 'plain.json'), JSON.stringify({ plain, empty }));
});

test('falls back without a browser', async ({ app, screen }) => {
  await app.open('/about');
  const heading = screen.getByRole('heading', { name: 'About' });
  const rect = await heading.boundingBox();
  const empty = join(out, '.no-browsers');
  mkdirSync(empty, { recursive: true });
  // The configured directory wins, then the platform cache: point both sources at nothing.
  const cleared = ['PLAYWRIGHT_BROWSERS_PATH', 'LOCALAPPDATA', 'USERPROFILE', 'XDG_CACHE_HOME', 'HOME'] as const;
  const previous = cleared.map((name) => process.env[name]);
  for (const name of cleared) process.env[name] = empty;
  let file;
  try {
    file = await app.screenshot('fallback', { annotations: [{ target: heading, label: '无浏览器' }] });
  } finally {
    cleared.forEach((name, index) => {
      const value = previous[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
  }
  writeFileSync(join(out, 'fallback.json'), JSON.stringify({ file, rect }));
});
`;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 一个像素的 RGB。 */
function rgb(image: RgbaImage, x: number, y: number): [number, number, number] {
  const at = (y * image.width + x) * 4;
  return [image.data[at]!, image.data[at + 1]!, image.data[at + 2]!];
}

/** 接近纯红的批注颜色。 */
function isRed(image: RgbaImage, x: number, y: number): boolean {
  const [r, g, b] = rgb(image, x, y);
  return r > 160 && g < 80 && b < 80;
}

/** 标签区域里红色背景与白色文字的像素数；矩形按像素取整覆盖。 */
function labelPixels(image: RgbaImage, box: Box): { red: number; white: number } {
  let red = 0;
  let white = 0;
  const left = Math.floor(box.x);
  const top = Math.floor(box.y);
  const right = Math.ceil(box.x + box.width);
  const bottom = Math.ceil(box.y + box.height);
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const [r, g, b] = rgb(image, x, y);
      if (r > 160 && g < 80 && b < 80) red += 1;
      if (r > 240 && g > 240 && b > 240) white += 1;
    }
  }
  return { red, white };
}

/** 断言矩形的四条边都是红框。 */
function expectBoxEdges(image: RgbaImage, box: Box): void {
  const midX = Math.round(box.x + box.width / 2);
  const midY = Math.round(box.y + box.height / 2);
  expect(isRed(image, Math.round(box.x + 1), midY), `left edge of ${JSON.stringify(box)}`).toBe(true);
  expect(isRed(image, Math.round(box.x + box.width - 2), midY), `right edge of ${JSON.stringify(box)}`).toBe(true);
  expect(isRed(image, midX, Math.round(box.y + 1)), `top edge of ${JSON.stringify(box)}`).toBe(true);
  expect(isRed(image, midX, Math.round(box.y + box.height - 2)), `bottom edge of ${JSON.stringify(box)}`).toBe(true);
}

/** 断言标签区域按布局画出了红底与白字。 */
function expectLabel(image: RgbaImage, box: Box, text: string): ReturnType<typeof layoutLabel> {
  const layout = layoutLabel(text, box, image, image.width / VIEWPORT.width);
  expect(layout.lines.length, `no label lines for ${text}`).toBeGreaterThan(0);
  expect(layout.x).toBeGreaterThanOrEqual(0);
  expect(layout.y).toBeGreaterThanOrEqual(0);
  expect(layout.x + layout.width).toBeLessThanOrEqual(image.width);
  expect(layout.y + layout.height).toBeLessThanOrEqual(image.height);
  const pixels = labelPixels(image, layout);
  expect(pixels.red, `no red label background for ${text}`).toBeGreaterThan(20);
  expect(pixels.white, `no white label text for ${text}`).toBeGreaterThan(0);
  return layout;
}

describe('app.screenshot annotations', () => {
  let app: FixtureApp;
  let project: FixtureProject;
  let outcome: RunOutcome;
  const warnings: string[] = [];

  beforeAll(async () => {
    app = await startFixtureApp();
    project = createProject({ 'tests/annotations.e2e.ts': SUITE });
    const spy = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      warnings.push(args.map((arg) => String(arg)).join(' '));
    });
    process.env['SCREENSHOT_ANNOTATIONS_OUT'] = project.dir;
    try {
      outcome = await runExisting(project, { appUrl: app.url });
    } finally {
      delete process.env['SCREENSHOT_ANNOTATIONS_OUT'];
      spy.mockRestore();
    }
  });

  afterAll(async () => {
    project?.cleanup();
    await app?.close();
  });

  /** 读取一个用例写入的 JSON。 */
  function output<T>(name: string): T {
    return JSON.parse(readFileSync(path.join(project.dir, name), 'utf8')) as T;
  }

  /** 读取用例产出的截图。 */
  async function screenshot(file: string): Promise<RgbaImage> {
    return decodePng(readFileSync(file));
  }

  /** 断言用例通过。 */
  function passed(title: string): void {
    const result = resultByTitle(outcome, title);
    expect(result.status, JSON.stringify(result.attempts.at(-1)?.error)).toBe('passed');
  }

  it('draws a red box and a numbered label around one target, at the original size', async () => {
    passed('annotates one target');
    const { file, rect } = output<{ file: string; rect: Box }>('one.json');
    const image = await screenshot(file);
    expect({ width: image.width, height: image.height }).toEqual(VIEWPORT);
    const box = imageBox(rect, VIEWPORT, image)!;
    expectBoxEdges(image, box);
    expectLabel(image, box, '1. 标题可见');
  });

  it('draws and numbers every annotation', async () => {
    passed('annotates several targets');
    const { file, rects } = output<{ file: string; rects: Box[] }>('several.json');
    const image = await screenshot(file);
    expect({ width: image.width, height: image.height }).toEqual(VIEWPORT);
    expect(rects).toHaveLength(2);
    rects.forEach((rect, index) => {
      const box = imageBox(rect, VIEWPORT, image)!;
      expectBoxEdges(image, box);
      expectLabel(image, box, `${String(index + 1)}. ${['标题', '返回首页'][index]!}`);
    });
  });

  it('wraps a long label by the box width', async () => {
    passed('wraps a long label');
    const { file, rect, label } = output<{ file: string; rect: Box; label: string }>('wrap.json');
    const image = await screenshot(file);
    const box = imageBox(rect, VIEWPORT, image)!;
    expectBoxEdges(image, box);
    const layout = layoutLabel(`1. ${label}`, box, image, image.width / VIEWPORT.width);
    expect(layout.lines.length).toBeGreaterThan(1);
    expectLabel(image, box, `1. ${label}`);
  });

  it('skips unresolved and ambiguous targets with a warning, and still saves the screenshot', async () => {
    passed('skips annotations that cannot be resolved');
    const { file, rect } = output<{ file: string; rect: Box }>('skips.json');
    const image = await screenshot(file);
    expect({ width: image.width, height: image.height }).toEqual(VIEWPORT);
    expectBoxEdges(image, imageBox(rect, VIEWPORT, image)!);
    const text = warnings.join('\n');
    expect(text).toContain('app.screenshot()');
    expect(text).toContain('matched no visible node');
    expect(text).toContain('matched 3 nodes');
  });

  it('skips a target outside the viewport with a warning', async () => {
    passed('skips a target outside the viewport');
    const { file, rect } = output<{ file: string; rect: Box }>('outside.json');
    const image = await screenshot(file);
    expectBoxEdges(image, imageBox(rect, VIEWPORT, image)!);
    expect(warnings.join('\n')).toContain('outside the viewport');
  });

  it('clips a partly visible box to the image edge', async () => {
    passed('clips a partly visible target');
    const { file, rect } = output<{ file: string; rect: Box }>('partial.json');
    expect(rect.y).toBeLessThan(0);
    const image = await screenshot(file);
    const box = imageBox(rect, VIEWPORT, image)!;
    expect(box.y).toBe(0);
    expect(box.height).toBe(30);
    expectBoxEdges(image, box);
  });

  it('does not change the page DOM', async () => {
    passed('leaves the page unchanged');
    expect(output<{ unchanged: boolean }>('side-effects.json').unchanged).toBe(true);
  });

  it('keeps the existing path for screenshots without annotations', async () => {
    passed('keeps screenshots without annotations unchanged');
    const { plain, empty } = output<{ plain: string; empty: string }>('plain.json');
    const image = await screenshot(plain);
    expect({ width: image.width, height: image.height }).toEqual(VIEWPORT);
    expect(readFileSync(empty)).toEqual(readFileSync(plain));
  });

  it('falls back to red boxes and numbers without a browser, and does not fail', async () => {
    passed('falls back without a browser');
    const { file, rect } = output<{ file: string; rect: Box }>('fallback.json');
    const image = await screenshot(file);
    expect({ width: image.width, height: image.height }).toEqual(VIEWPORT);
    expectBoxEdges(image, imageBox(rect, VIEWPORT, image)!);
    expect(warnings.join('\n')).toContain('headless Chromium');
  });
});
