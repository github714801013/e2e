/**
 * `app.screenshot` 批注合成器的纯函数：几何换算、裁剪、标签版式、HTML 转义与无浏览器兜底。
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveExpression, type SemanticNode } from '@e2e-dev/core/lib/engine/index';
import {
  annotationHtml,
  escapeHtml,
  fallbackAnnotate,
  imageBox,
  layoutLabel,
  type PlacedAnnotation,
} from '@e2e-dev/core/lib/internal/annotation-layout';
import { decodePng, encodePng, type RgbaImage } from '@e2e-dev/core/lib/internal/image';
import { captureAnnotated, screenshotAnnotations } from '@e2e-dev/core/lib/run/annotations';
import type { Locator } from '@e2e-dev/core/lib/types';
import { screenOver } from '../helpers/screen-over.ts';
import { snapshot } from '../helpers/snapshot.ts';

const VIEWPORT = { width: 100, height: 50 };
const WHITE = [255, 255, 255, 255] as const;
const RED = [224, 0, 0, 255] as const;

/** 全白的图像。 */
function white(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8Array(width * height * 4).fill(255) };
}

/** 图像中一个像素的 RGBA。 */
function pixel(image: RgbaImage, x: number, y: number): number[] {
  const at = (y * image.width + x) * 4;
  return [...image.data.subarray(at, at + 4)];
}

/** 图像中是否出现了接近纯红的像素。 */
function hasRed(image: RgbaImage): boolean {
  for (let at = 0; at < image.data.length; at += 4) {
    if (image.data[at]! > 160 && image.data[at + 1]! < 80 && image.data[at + 2]! < 80) return true;
  }
  return false;
}

/** 某个像素是否接近纯红。 */
function isRedAt(image: RgbaImage, x: number, y: number): boolean {
  const [red, green, blue] = pixel(image, x, y);
  return red! > 160 && green! < 80 && blue! < 80;
}

describe('imageBox', () => {
  it('按图像宽度与视口宽度的比例换算矩形', () => {
    expect(imageBox({ x: 10, y: 20, width: 30, height: 15 }, VIEWPORT, { width: 200, height: 100 })).toEqual({
      x: 20,
      y: 40,
      width: 60,
      height: 30,
    });
  });

  it('把部分可见的矩形裁剪到视口再换算', () => {
    expect(imageBox({ x: 80, y: 40, width: 50, height: 50 }, VIEWPORT, { width: 100, height: 50 })).toEqual({
      x: 80,
      y: 40,
      width: 20,
      height: 10,
    });
  });

  it('把左上角在视口外的矩形裁剪到原点', () => {
    expect(imageBox({ x: -10, y: -10, width: 30, height: 30 }, VIEWPORT, { width: 100, height: 50 })).toEqual({
      x: 0,
      y: 0,
      width: 20,
      height: 20,
    });
  });

  it('完全在视口外时返回 undefined', () => {
    expect(imageBox({ x: 500, y: 500, width: 30, height: 15 }, VIEWPORT, { width: 100, height: 50 })).toBeUndefined();
  });

  it('视口宽度无效时返回 undefined', () => {
    expect(imageBox({ x: 0, y: 0, width: 10, height: 10 }, { width: 0, height: 50 }, { width: 100, height: 100 })).toBeUndefined();
  });

  it('缩放到图像像素后仍然裁剪到图像边界', () => {
    expect(imageBox({ x: 90, y: 40, width: 20, height: 20 }, VIEWPORT, { width: 50, height: 25 })).toEqual({
      x: 45,
      y: 20,
      width: 5,
      height: 5,
    });
  });
});

describe('layoutLabel', () => {
  it('短标签放在框上方，水平居中，底边贴着框顶', () => {
    const box = { x: 10, y: 100, width: 120, height: 20 };
    const layout = layoutLabel('1. 标题可见', box, { width: 200, height: 200 }, 1);
    expect(layout.lines).toEqual(['1. 标题可见']);
    expect(layout.y + layout.height).toBe(box.y);
    expect(layout.x).toBeGreaterThanOrEqual(box.x);
    expect(layout.x + layout.width).toBeLessThanOrEqual(box.x + box.width);
    expect(layout.fontSize).toBe(20);
  });

  it('长标签按框宽换行成多行', () => {
    const box = { x: 0, y: 300, width: 70, height: 20 };
    const text = '1. 这一段很长的中文验证点需要按照框的宽度自动折行显示';
    const layout = layoutLabel(text, box, { width: 200, height: 400 }, 1);
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(layout.height).toBe(layout.lines.length * layout.lineHeight);
    expect(layout.width).toBeLessThanOrEqual(box.width);
  });

  it('上方放不下时画进框内，放不下的一行以省略号截断', () => {
    const box = { x: 0, y: 0, width: 70, height: 20 };
    const layout = layoutLabel('1. 一段很长很长很长很长的验证点文字', box, { width: 200, height: 100 }, 1);
    expect(layout.y).toBe(box.y);
    expect(layout.lines).toHaveLength(1);
    expect(layout.lines[0]!.endsWith('…')).toBe(true);
    expect(layout.height).toBeLessThanOrEqual(box.height);
  });

  it('上方放不下但框下方放得下时，完整的标签画在框下方', () => {
    const box = { x: 10, y: 10, width: 140, height: 20 };
    const layout = layoutLabel('1. 标题可见', box, { width: 200, height: 200 }, 1);
    expect(layout.lines).toEqual(['1. 标题可见']);
    expect(layout.y).toBe(box.y + box.height);
  });

  it('标签不越出图像右边界', () => {
    const box = { x: 90, y: 200, width: 10, height: 20 };
    const layout = layoutLabel('1. 验证', box, { width: 100, height: 300 }, 1);
    expect(layout.x).toBeGreaterThanOrEqual(0);
    expect(layout.x + layout.width).toBeLessThanOrEqual(100);
  });

  it('框内放不下全部行时，最后一行以省略号截断', () => {
    const box = { x: 0, y: 0, width: 40, height: 40 };
    const layout = layoutLabel('1. 一段很长很长很长很长很长很长的验证点文字', box, { width: 200, height: 100 }, 1);
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(layout.lines.at(-1)!.endsWith('…')).toBe(true);
    expect(layout.height).toBeLessThanOrEqual(box.height);
  });

  it('按图像缩放放大字号', () => {
    const layout = layoutLabel('1. 验证', { x: 10, y: 100, width: 80, height: 20 }, { width: 400, height: 300 }, 2);
    expect(layout.fontSize).toBe(40);
  });

  it('框内没有一行的高度时不画标签', () => {
    const layout = layoutLabel('1. 验证', { x: 0, y: 0, width: 10, height: 5 }, { width: 100, height: 100 }, 1);
    expect(layout.lines).toEqual([]);
    expect(layout.height).toBe(0);
  });
});

describe('escapeHtml', () => {
  it('转义会破坏 HTML 的字符', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
});

describe('annotationHtml', () => {
  it('把原图作为 data URI 嵌入，并按换算后的矩形画框与标签', () => {
    const annotations: PlacedAnnotation[] = [{ text: '<b>验证点</b>', box: { x: 10, y: 100, width: 200, height: 20 } }];
    const html = annotationHtml(new Uint8Array([1, 2, 3]), { width: 300, height: 200 }, annotations, 1);
    expect(html).toContain('data:image/png;base64,AQID');
    expect(html).toContain('left:10px;top:100px;width:200px;height:20px');
    expect(html).toContain('1. &lt;b&gt;验证点&lt;/b&gt;');
    expect(html).not.toContain('<b>验证点</b>');
  });

  it('按顺序给多个标注编号', () => {
    const annotations: PlacedAnnotation[] = [
      { text: '第一个', box: { x: 0, y: 100, width: 100, height: 20 } },
      { text: '第二个', box: { x: 0, y: 200, width: 100, height: 20 } },
    ];
    const html = annotationHtml(new Uint8Array([1]), { width: 300, height: 300 }, annotations, 1);
    expect(html).toContain('1. 第一个');
    expect(html).toContain('2. 第二个');
  });
});

describe('fallbackAnnotate', () => {
  it('画红框和序号，图像尺寸不变', () => {
    const source = white(100, 50);
    const annotated = fallbackAnnotate(source, [{ text: '验证点', box: { x: 10, y: 10, width: 30, height: 20 } }], 1);
    expect({ width: annotated.width, height: annotated.height }).toEqual({ width: 100, height: 50 });
    // 四条边都是红色。
    expect(pixel(annotated, 20, 10)).toEqual([...RED]);
    expect(pixel(annotated, 20, 29)).toEqual([...RED]);
    expect(pixel(annotated, 10, 20)).toEqual([...RED]);
    expect(pixel(annotated, 39, 20)).toEqual([...RED]);
    // 框内与框外的原始像素保持不变（序号画在框上方）。
    expect(pixel(annotated, 30, 20)).toEqual([...WHITE]);
    expect(pixel(annotated, 80, 40)).toEqual([...WHITE]);
    // 序号落在框上方的一小块区域里。
    expect(hasRed(annotated)).toBe(true);
  });

  it('两位序号把两个数字都画出来', () => {
    const source = white(100, 50);
    const annotations: PlacedAnnotation[] = Array.from({ length: 10 }, (_, index) => ({
      text: `验证点${String(index + 1)}`,
      box: { x: 10, y: 10 + index * 4, width: 10, height: 2 },
    }));
    const annotated = fallbackAnnotate(source, annotations, 1);
    // 第 10 条框在 y=46，序号 "10" 画在框上方：第一个数字占 x=13..15，第二个占 x=17..19。
    let secondDigit = false;
    for (let y = 40; y <= 44; y += 1) {
      for (let x = 17; x <= 19; x += 1) {
        if (pixel(annotated, x, y).join(',') !== WHITE.join(',')) secondDigit = true;
      }
    }
    expect(secondDigit).toBe(true);
  });

  it('框贴着图像顶部时序号画进框内', () => {
    const source = white(100, 50);
    const annotated = fallbackAnnotate(source, [{ text: '验证点', box: { x: 10, y: 0, width: 30, height: 20 } }], 1);
    // 框内左上角出现序号像素。
    expect(pixel(annotated, 14, 3)).not.toEqual([...WHITE]);
  });
});

describe('screenshotAnnotations', () => {
  const target = {} as Locator;

  it('没有 options 或没有 annotations 时保持原行为', () => {
    expect(screenshotAnnotations(undefined)).toBeUndefined();
    expect(screenshotAnnotations({})).toBeUndefined();
  });

  it('返回传入的批注', () => {
    expect(screenshotAnnotations({ annotations: [{ target, label: '验证点' }] })).toEqual([{ target, label: '验证点' }]);
  });

  it('拒绝非数组的 annotations', () => {
    expect(() => screenshotAnnotations({ annotations: 'x' } as unknown as Parameters<typeof screenshotAnnotations>[0])).toThrow(
      expect.objectContaining({ code: 'INVALID_ARGUMENT' }),
    );
  });

  it('拒绝不是对象的 target', () => {
    expect(() =>
      screenshotAnnotations({ annotations: [{ target: null, label: '验证点' }] } as unknown as Parameters<typeof screenshotAnnotations>[0]),
    ).toThrow(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
    expect(() =>
      screenshotAnnotations({ annotations: [{ target: '#x', label: '验证点' }] } as unknown as Parameters<typeof screenshotAnnotations>[0]),
    ).toThrow(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
  });

  it('拒绝空标签', () => {
    expect(() => screenshotAnnotations({ annotations: [{ target, label: '   ' }] })).toThrow(
      expect.objectContaining({ code: 'INVALID_ARGUMENT' }),
    );
  });

  it('拒绝未知的 options 与批注字段', () => {
    expect(() => screenshotAnnotations({ annotation: [] } as unknown as Parameters<typeof screenshotAnnotations>[0])).toThrow(
      expect.objectContaining({ code: 'INVALID_ARGUMENT' }),
    );
    expect(() =>
      screenshotAnnotations({ annotations: [{ target, label: '验证点', extra: true }] } as unknown as Parameters<typeof screenshotAnnotations>[0]),
    ).toThrow(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
  });
});

describe('captureAnnotated 经设备尺寸 fake engine', () => {
  it('把竖屏视口映射到截图像素，并在目标位置画框', async () => {
    const artifactsDir = mkdtempSync(path.join(tmpdir(), 'e2e-annotations-device-'));
    try {
      mkdirSync(path.join(artifactsDir, 'screenshots'), { recursive: true });
      const viewport = { width: 400, height: 800 };
      const node: SemanticNode = {
        ref: { id: 'card', revision: '' },
        role: 'group',
        name: 'Card',
        testId: 'card',
        rect: { x: 50, y: 100, width: 100, height: 50 },
      };
      const { screen, engine } = await screenOver({
        locate: (expression) => resolveExpression(expression, [node]),
        observe: () => snapshot([node], { viewport }),
        screenshot: async () => encodePng(white(800, 1600)),
        artifactsDir,
        timeoutMs: 2_000,
      });
      const warnings: string[] = [];
      const relative = await captureAnnotated(engine, artifactsDir, 'device', [
        { target: screen.getByTestId('card'), label: '验证点' },
      ]);
      expect(relative).toBe(path.join('screenshots', '001-device.png'));
      const annotated = await decodePng(readFileSync(path.join(artifactsDir, relative)));
      expect({ width: annotated.width, height: annotated.height }).toEqual({ width: 800, height: 1600 });
      // 换算后的矩形是 x=100..299、y=200..299，四条边的内缘都是红色。
      expect(isRedAt(annotated, 101, 250)).toBe(true);
      expect(isRedAt(annotated, 298, 250)).toBe(true);
      expect(isRedAt(annotated, 200, 201)).toBe(true);
      expect(isRedAt(annotated, 200, 298)).toBe(true);
      expect(warnings).toEqual([]);
    } finally {
      rmSync(artifactsDir, { recursive: true, force: true });
    }
  });
});
