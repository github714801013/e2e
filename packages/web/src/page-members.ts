/**
 * What `context` and every `screen` share: `goto`, `url`, and
 * `evaluate`, on the tab a call names. The browser's calls name no screen,
 * so they go to the tab shown; a screen's name that screen's tab. Each
 * screen adds `locator` and `frameLocator`, the engine's own queries on it.
 * Also the step helpers both build their members with.
 */

import {
  customLocator,
  Deadline,
  isTimeoutReason,
  rejectUnknownOptions,
  resolveNavigationUrl,
  scopeScreen,
  TestError,
  validateJsonValue,
  type EngineApp,
  type EngineCall,
  type EngineStepFactory,
  type JsonValue,
  type Locator,
  type LocatorExpression,
  type Screen,
} from '@e2e-dev/core/engine';
import { compileEvaluation, decodeEvaluation, pageFunctionSource } from './evaluation.ts';
import type { FrameScreen, WebScreenMembers } from './fixtures.ts';
import { frameNode, selectorNode } from './locators.ts';
import { pageScriptFailure } from './support.ts';
import type { PlaywrightSurface } from './surface.ts';

/** What `goto` takes beside the URL. */
export interface GotoOptions {
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle';
  timeout?: number;
}

export type PageMembers = Pick<WebScreenMembers, 'goto' | 'url' | 'evaluate'>;

/** How much earlier than its call a wait inside it gives up, so it reports what it waited for rather than the step's bare timeout. */
const WAIT_MARGIN_MS = 250;

/** The deadline a wait inside a call of `timeoutMs` gives up at: a little before the call's own. */
export function waitDeadline(timeoutMs: number): Deadline {
  return new Deadline(Math.max(0, timeoutMs - Math.min(WAIT_MARGIN_MS, timeoutMs / 10)));
}

/**
 * Whether `call` ended because its own budget ran out, not because the test
 * was cancelled. Under load the call's timer can fire before the earlier
 * `waitDeadline` of a wait inside it, which then reports what it waited for
 * rather than a bare cancellation.
 */
export function callTimedOut(call: EngineCall): boolean {
  return call.signal.aborted && isTimeoutReason(call.signal.reason);
}

/** The timeout a call's options name, for a step whose budget they may set. */
export function timeoutOption(options: unknown): number | undefined {
  return typeof options === 'object' && options !== null ? (options as { readonly timeout?: number }).timeout : undefined;
}

/** Resolves a URL a test wrote against the app's: relative to `app.url` on the run's port, refused for a scheme or a file the harness refuses. */
export function urlResolver(app: EngineApp): (url: string) => string {
  return (url) => resolveNavigationUrl(url, app.base).url;
}

function requireSelector(method: string, selector: unknown): string {
  if (typeof selector !== 'string' || selector.length === 0) {
    throw new TestError('INVALID_LOCATOR', `${method}() requires a nonempty selector`);
  }
  return selector;
}

/** The page members of `owner` (`context`, or `screen`), which names them in their failures and steps. */
export function pageMembers(surface: PlaywrightSurface, step: EngineStepFactory, resolveUrl: (url: string) => string, owner: 'context' | 'screen'): PageMembers {
  const evaluate = step({ name: `${owner}.evaluate` }, async (call, fn: string | ((arg?: never) => JsonValue | Promise<JsonValue>), arg?: JsonValue): Promise<JsonValue> => {
    const source = typeof fn === 'string' ? fn : pageFunctionSource(fn);
    validateJsonValue(arg, 'evaluate argument');
    const compiled = compileEvaluation(source, arg !== undefined);
    // JSON safety is checked above; Playwright's recursive argument type cannot expand JsonValue.
    const input: unknown = arg;
    // A handle, not a value: the boundary resolves to a string, which Playwright
    // keeps out of its in-page serializer when it is taken back from a handle.
    const report = await surface.guard(call, 'evaluate', (operation) => surface.onTab(operation, async ({ page }) => {
      try {
        const handle = await page.evaluateHandle(compiled, input);
        try {
          return await handle.jsonValue();
        } finally {
          await handle.dispose().catch(() => undefined);
        }
      } catch (cause) {
        throw (await pageScriptFailure(page, cause, 'evaluate', operation.timeoutMs)) ?? cause;
      }
    }));
    return decodeEvaluation(report) as JsonValue;
  });
  return {
    goto: step<[url: string, options?: GotoOptions], void>(
      { name: `${owner}.goto`, label: (url) => String(url), timeout: (_url, options) => timeoutOption(options) ?? 'test' },
      async (call, url, options) => {
        const resolved = resolveUrl(url);
        await surface.guard(call, 'navigation', (operation) => surface.navigating(
          operation,
          (page) => page.goto(resolved, { waitUntil: options?.waitUntil ?? 'load', timeout: operation.timeoutMs }),
          { openPage: true },
        ));
      },
    ),
    url: step({ name: `${owner}.url` }, (call) => surface.guard(call, 'url', (operation) => surface.onTab(operation, async ({ page }) => page.url()))),
    evaluate: evaluate as PageMembers['evaluate'],
  };
}

/** `extend().screen`: the page members of one screen, on that screen's tab whichever one is shown, and its selector queries. */
export function screenMembers(surface: PlaywrightSurface, screen: Screen, step: EngineStepFactory, resolveUrl: (url: string) => string): WebScreenMembers {
  return {
    ...pageMembers(surface, step, resolveUrl, 'screen'),
    ...selectorMembers(screen, 'screen'),
  };
}

/** The selector queries `owner` adds; the deprecated `browser` keeps them for scripts written before 0.27. */
export function selectorMembers(screen: Screen, owner: 'screen' | 'browser'): Pick<WebScreenMembers, 'locator' | 'frameLocator'> {
  return {
    locator(selector: string, options?: { within?: Locator }) {
      const valid = requireSelector(`${owner}.locator`, selector);
      rejectUnknownOptions(`${owner}.locator`, options, ['within'], 'INVALID_LOCATOR');
      return customLocator(screen, selectorNode(valid), { within: options?.within, api: `${owner}.locator({ within })` });
    },
    frameLocator: (selector) => frameScreen(screen, [requireSelector(`${owner}.frameLocator`, selector)]),
  };
}

/**
 * The scope for the innermost of `frames` (outermost first). Every query and
 * both escape hatches compile through the same `frame` chain, so a `locator`
 * inside it resolves against the innermost document.
 */
function frameScreen(screen: Screen, frames: readonly [string, ...string[]]): FrameScreen {
  const [outermost, ...inner] = frames;
  const wrapInner = (expression: LocatorExpression): LocatorExpression => inner.reduceRight<LocatorExpression>((source, selector) => frameNode(selector, source), expression);
  const scoped = scopeScreen(screen, (expression) => frameNode(outermost, wrapInner(expression)));
  return Object.assign(scoped, {
    // TypeScript allows no second argument, but JavaScript and `run_code` can pass one: refuse it rather than drop a `within`.
    locator: (selector: string, options?: unknown) => {
      if (options !== undefined) {
        throw new TestError(
          'INVALID_LOCATOR',
          'locator() on a frameLocator takes no options; to run a selector inside a locator in the frame, use screen.locator(selector, { within })',
        );
      }
      return customLocator(scoped, selectorNode(requireSelector('locator', selector)));
    },
    frameLocator: (selector: string) => frameScreen(screen, [...frames, requireSelector('frameLocator', selector)]),
  });
}
