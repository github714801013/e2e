/**
 * What engine-level tests drive the web engine through, as core drives it:
 * a worker started from `web()`, a handle it opens with the events and
 * background errors it reports, a call like the one core makes, and a step
 * builder for `context.browser` and screen members that records each step.
 */

import {
  EngineError,
  TestError,
  type EngineApp,
  type EngineCall,
  type EngineEvent,
  type EngineOpenOptions,
  type EngineStartOptions,
  type EngineStepFactory,
  type Screen,
} from '@e2e-dev/core/engine';
import { createScreen, type ScreenContext } from '@e2e-dev/core/lib/locator/screen';
import { createBrowser, type Browser } from '../../src/browser.ts';
import { web, type WebEngine } from '../../src/engine.ts';
import type { WebOptions } from '../../src/options.ts';
import type { WebWorkerData } from '../../src/provider.ts';
import { urlResolver } from '../../src/page-members.ts';
import { PlaywrightSurface } from '../../src/surface.ts';
import { WebWorker } from '../../src/worker.ts';

/** A step's own numeric `timeout`, as core reads it: 0 is no limit, and a negative or non-finite one is refused. */
function stepTimeout(timeout: number, api: string): number {
  if (!Number.isFinite(timeout) || timeout < 0) throw new TestError('INVALID_ARGUMENT', `${api} timeout must be a finite number of milliseconds, 0 or more; got ${String(timeout)}`);
  return timeout === 0 ? Number.POSITIVE_INFINITY : timeout;
}

/** A call with `timeoutMs` and no deadline of its own, as an engine method receives it. */
export function call(overrides: Partial<EngineCall> = {}): EngineCall {
  return { signal: new AbortController().signal, timeoutMs: 10_000, origin: 'test', ...overrides };
}

/**
 * The app core hands an engine: `url` as declared, parsed as core's base
 * URL, at its `origin`. Without core's policy: a test may serve a host core
 * would refuse plain HTTP for.
 */
export function appAt(url: string | undefined, extra: Partial<EngineApp> & { readonly declared?: Record<string, unknown> } = {}): EngineApp {
  const parsed = url !== undefined && URL.canParse(url) ? new URL(url) : undefined;
  const file = parsed?.protocol === 'file:';
  const base = parsed === undefined ? undefined : { href: parsed.href, origin: file ? 'file://' : parsed.origin, basePath: parsed.pathname };
  const origin = parsed === undefined || file ? undefined : parsed.origin;
  const site = parsed === undefined || file ? undefined : parsed.hostname;
  return {
    ...(base === undefined ? {} : { base }),
    ...(origin === undefined ? {} : { origin }),
    ...(site === undefined ? {} : { site }),
    ...extra,
    declared: { ...(url === undefined ? {} : { url }), ...extra.declared },
  };
}

export interface StartedWorker {
  readonly engine: WebEngine;
  readonly worker: WebWorker;
  readonly notices: string[];
}

/** Starts one worker of `web(options)`, or of `engine`, for `app`. */
export async function startWorker(
  options: WebOptions | WebEngine = {},
  start: Partial<EngineStartOptions<WebWorkerData>> = {},
): Promise<StartedWorker> {
  const engine = 'start' in options ? options : web(options);
  const notices: string[] = [];
  const worker = await engine.start({
    app: appAt(undefined),
    projectRoot: process.cwd(),
    headed: false,
    signal: new AbortController().signal,
    onEvent: (event) => notices.push(event.message),
    ...start,
  });
  if (!(worker instanceof WebWorker)) throw new Error('web() started a worker that is not a WebWorker');
  return { engine, worker, notices };
}

export interface OpenedHandle {
  readonly handle: PlaywrightSurface;
  /** Every event the handle reported but `error`, in order. */
  readonly events: EngineEvent[];
  /** Every background error the handle reported as an `error` event. */
  readonly errors: unknown[];
  /** Disposes the handle. */
  close(): Promise<void>;
}

/** Opens one handle on `worker`, recording what it reports. */
export async function openHandle(worker: WebWorker, options: Partial<EngineOpenOptions> = {}): Promise<OpenedHandle> {
  const events: EngineEvent[] = [];
  const errors: unknown[] = [];
  const handle = await worker.open({
    signal: new AbortController().signal,
    onEvent: (event) => (event.type === 'error' ? errors.push(event.error) : events.push(event)),
    ...options,
  });
  return { handle, events, errors, close: () => handle.dispose({ signal: AbortSignal.timeout(10_000) }) };
}

/** One step a `testStep` factory ran. */
export interface RecordedStep {
  readonly name: string;
  readonly label: string;
  readonly kind: 'resource' | 'assertion';
  readonly timeoutMs: number;
  readonly verifies: boolean;
}

export interface StepTimeouts {
  readonly action?: number;
  readonly assertion?: number;
  readonly test?: number;
}

/**
 * A step builder as core's: each step resolves its budget the way core does
 * (`action` by default, `assertion`, `test`, a number, 0 for none, `false`
 * for the test's), capped by the test's, aborts its call with a timeout
 * reason at that budget, and records itself in `steps`, with the budget it
 * declared.
 */
export function testStep(steps: RecordedStep[] = [], timeouts: StepTimeouts = {}, screenId?: string): EngineStepFactory {
  const action = timeouts.action ?? 5_000;
  const assertion = timeouts.assertion ?? 5_000;
  const test = timeouts.test ?? 10_000;
  return (options, run) => (...args) => {
    const kind = options.kind ?? 'resource';
    const label = options.label?.(...args) ?? '';
    let budget: number;
    try {
      const declared = typeof options.timeout === 'function' ? options.timeout(...args) : options.timeout;
      budget =
        declared === undefined || declared === 'action' ? action
        : declared === 'assertion' ? assertion
        : declared === 'test' || declared === false ? test
        : stepTimeout(declared, options.name);
    } catch (cause) {
      return Promise.reject(cause);
    }
    // As core's: no step outlives the test, so a budget of none is the test's.
    const timeoutMs = Math.min(budget, test);
    steps.push({ name: options.name, label, kind, timeoutMs: budget, verifies: options.verifies ?? kind === 'assertion' });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new EngineError('OPERATION_TIMEOUT', `the step exceeded its ${String(timeoutMs)}ms budget`, { retryable: false })), timeoutMs);
    const stepCall: EngineCall = { signal: controller.signal, timeoutMs, origin: 'test', ...(screenId === undefined ? {} : { screenId }) };
    return Promise.resolve()
      .then(() => run(stepCall, ...args))
      .finally(() => clearTimeout(timer));
  };
}

/** A core screen over no engine, for members that build locators without reading the page. */
export function testScreen(): Screen {
  return createScreen({ engine: { session: {}, screen: undefined } } as unknown as ScreenContext);
}

/** The deprecated `browser` over `handle`, whose members `context` shares, its steps recorded in `steps`. */
export function browserOf(handle: PlaywrightSurface, steps: RecordedStep[] = [], timeouts: StepTimeouts = {}): Browser {
  return createBrowser(handle, testStep(steps, timeouts), urlResolver(handle.worker.app), testScreen()).browser;
}
