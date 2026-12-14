/**
 * The browser members on `context`: what a test asks of the browser rather than of a
 * control on the page. It lives here, not in core, because the harness knows
 * the engine contract and never a platform's shape. Every async method runs
 * as a `browser.<method>` step bounded by the action timeout, or by the
 * test's for a navigation; `expect(context)` reaches the matchers
 * attached through `expectable`.
 *
 * Layering rule: validation (URL resolution, JSON checks, cookie URLs, the
 * download trigger) runs outside `surface.guard`, so a runner error keeps its
 * classification and only Playwright faults are translated. The URL rule is
 * never re-implemented here: `resolveNavigationUrl` is the one place that
 * says which URLs a test may open.
 */

import { openAsBlob } from 'node:fs';
import { copyFile, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import type { Download, Page, Request, Response, Route } from 'playwright-core';
import type { ActionOptions, JsonValue, Locator, Screen, TextMatch } from '@e2e-dev/core';
import type { FrameScreen } from './fixtures.ts';
import {
  describePattern,
  EngineError,
  expectable,
  matchesText,
  pollCondition,
  raceAbort,
  rejectUnknownOptions,
  TestError,
  toTextPattern,
  urlMatches,
  withTimeout,
  type EngineCall,
  type Expectable,
  type WebResponse,
  type EngineStepFactory,
  type ViewportSize,
} from '@e2e-dev/core/engine';
import { obj } from './objects.ts';
import { classifyInputError } from './actions.ts';
import {
  clockInstallLabel,
  clockTicks,
  clockTicksLabel,
  clockTime,
  clockTimeLabel,
  pausedInThePast,
  translateClockError,
  type BrowserClock,
  type ClockCall,
} from './clock.ts';
import { cookieUrlsLabel, resolveCookieUrl, resolveCookieUrls, validateCookies } from './cookies.ts';
import type { AttemptTab } from './attempt-session.ts';
import type { DialogHandler } from './dialogs.ts';
import { onDownloads, saveDownloadsTo, saveFromBrowser, saveLocally } from './downloads.ts';
import { isTestErrorCode, message as causeMessage, sanitizeFilename, translatePwError, traverseHistory } from './support.ts';
import { callTimedOut, pageMembers, selectorMembers, timeoutOption, waitDeadline, type GotoOptions } from './page-members.ts';
import { initScriptLabel, testInitScriptSource } from './init-scripts.ts';
import { MEDIA_KEYS, mediaLabel, mediaProblem, type WebMedia } from './media.ts';
import { lowercaseNames } from './protected-app.ts';
import { parseContinue, parseFulfill, requireNoArguments } from './route-options.ts';
import {
  patternLabel,
  routeMethodMatches,
  routePatternsEqual,
  toRoutePattern,
  toWaitPattern,
  type NormalizedRoutePattern,
} from './route-pattern.ts';
import { describeExpectedUrl, urlPattern } from './url-glob.ts';
import type { BrowserName } from './browser-connection.ts';
import type { PlaywrightSurface } from './surface.ts';
import { createWebMcp, type WebMcp } from './webmcp.ts';

/**
 * One of `json`, `body`, or `path`, or none for an empty body. `path` names a
 * file relative to the project root; its `Content-Type` follows its
 * extension unless `contentType` or a `content-type` header sets one.
 */
export type RouteFulfillResponse = {
  status?: number;
  /** Response headers; `set-cookie` may join several cookies with `\n`, as `route.fetch()` reports them. */
  headers?: Record<string, string>;
  /** Sets the `Content-Type` response header. */
  contentType?: string;
} & (
  | { json: JsonValue; body?: never; path?: never }
  | { body: string | Uint8Array; json?: never; path?: never }
  | { path: string; json?: never; body?: never }
  | { body?: never; json?: never; path?: never }
);

/** What `continue` changes about the request before it goes to the network. */
export interface RouteContinueOverrides {
  /** Resolved against the base URL like `goto`; must keep the request's scheme. */
  url?: string;
  /** Request method. */
  method?: string;
  /** Replaces every request header; `undefined` drops one, and the configured `headers` for an allowed origin are added on top. */
  headers?: Record<string, string | undefined>;
  /** Request body. */
  postData?: string;
}

/** A request the page made: what a route handler reads as `route.request` and `waitForRequest` returns. */
export interface WebRequest {
  /** Request URL. */
  readonly url: string;
  /** HTTP method, as the page sent it. */
  readonly method: string;
  /**
   * Request headers, lower-cased names. The cookie headers the browser adds
   * on its own are there only when a route intercepts the request, so always
   * in `route.request`.
   */
  readonly headers: Readonly<Record<string, string>>;
  /** Request body as text; absent when the request has none. */
  readonly postData?: string;
}

/** What `waitForResponse` returns and its predicate reads: a `WebResponse` and the request it answers. */
export interface PageResponse extends WebResponse {
  /** The request this response answers. */
  readonly request: WebRequest;
}

export interface WebRoute {
  /** The intercepted request. */
  readonly request: WebRequest;
  /** Reads the upstream response without deciding the route or following redirects. */
  fetch(): Promise<WebResponse>;
  /** Fulfills the intercepted request once. */
  fulfill(response: RouteFulfillResponse): Promise<void>;
  /** Sends the intercepted request to the network once, skipping every other route. */
  continue(overrides?: RouteContinueOverrides): Promise<void>;
  /** Hands the intercepted request to the route registered before this one, or the network when none matches. */
  fallback(): Promise<void>;
  /** Aborts the intercepted request once. */
  abort(): Promise<void>;
}

/** A URL pattern narrowed to one HTTP method. */
export interface RouteMatcher {
  /** The HTTP method to match, case-insensitive: `'POST'` and `'post'` are the same. */
  readonly method: string;
  /**
   * The URL pattern: a string using the same grammar as a plain `route`
   * pattern, or a `RegExp`. `route`, `waitForResponse`, and `waitForRequest`
   * match requests against it; `unroute` compares it structurally.
   */
  readonly url: string | RegExp;
}

/** The response type `request` returns too, defined in core so the shapes cannot drift. */
export type { WebResponse } from '@e2e-dev/core/engine';

/**
 * Reads the body once the response is known and keeps the outcome: a body
 * that arrived returns a copy of its bytes on every call, a body the browser could not
 * read rejects every call with `ACTION_FAILED` naming the cause. Swallowing
 * that failure would hand the test an empty string the server never sent,
 * indistinguishable from a real empty body. `failure` names the reason the
 * browser reported on a page request (`net::ERR_CONTENT_LENGTH_MISMATCH` for
 * a connection cut short of the declared length, `net::ERR_ABORTED` for a
 * request the page aborted), and the error behind the read is the fallback,
 * as for a redirect, whose body the browser never keeps.
 */
async function readResponseBody(
  api: 'waitForResponse' | 'route.fetch',
  body: () => Promise<Buffer>,
  failure: () => string | undefined = () => undefined,
): Promise<() => Promise<Buffer>> {
  try {
    const bytes = await body();
    return () => Promise.resolve(Buffer.from(bytes));
  } catch (cause) {
    const error = new TestError(
      'ACTION_FAILED',
      `${api}: response body could not be read: ${failure() ?? causeMessage(cause)}`,
    );
    return () => Promise.reject(error);
  }
}

/** The `WebRequest` over a Playwright request: one reading for route handlers and `waitForRequest`, so the two cannot drift. */
function webRequest(request: Request): WebRequest {
  const postData = request.postData();
  return {
    url: request.url(),
    method: request.method(),
    headers: request.headers(),
    ...(postData === null ? {} : { postData }),
  };
}

/**
 * Keeps the failure of a test's wait predicate away from Playwright: its
 * waiter rewrites the message of whatever the predicate throws, in place,
 * and fails on a thrown non-`Error`. `call` throws a stand-in that remembers
 * the cause, and `translate`, given to `surface.guard`, throws that cause
 * untranslated, so an `expect` in a predicate keeps `ASSERTION_FAILED` and a
 * plain throw reads as the test's own `ERROR`, never `ENGINE_FAILURE`. Only
 * the rejection that ended the wait is translated, so a predicate that fails
 * after a timeout cannot replace it.
 */
function predicateFailures() {
  const causes = new WeakMap<Error, { readonly cause: unknown }>();
  return {
    async call<T>(predicate: (candidate: T) => unknown, candidate: T): Promise<boolean> {
      try {
        return Boolean(await predicate(candidate));
      } catch (cause) {
        const standIn = new Error('wait predicate failed');
        causes.set(standIn, { cause });
        throw standIn;
      }
    },
    translate(cause: unknown, label: string): Error {
      const failure = cause instanceof Error ? causes.get(cause) : undefined;
      if (failure !== undefined) throw failure.cause;
      return translatePwError(cause, label);
    },
  };
}

type PredicateFailures = ReturnType<typeof predicateFailures>;

/** Memoizes `make` per candidate, so the view a wait predicate saw is the one the wait returns. */
function viewOnce<Candidate extends object, View>(make: (candidate: Candidate) => View): (candidate: Candidate) => View {
  const views = new WeakMap<Candidate, View>();
  return (candidate) => {
    let view = views.get(candidate);
    if (view === undefined) {
      view = make(candidate);
      views.set(candidate, view);
    }
    return view;
  };
}

/** The `WebResponse` over a Playwright response's metadata and a reader for its body bytes. */
function webResponse(
  response: { url(): string; status(): number; headers(): Record<string, string> },
  body: () => Promise<Buffer>,
): WebResponse {
  const text = async (): Promise<string> => new TextDecoder().decode(await body());
  return {
    url: response.url(),
    status: response.status(),
    headers: response.headers(),
    body,
    // oxlint-disable-next-line e2e/no-unchecked-json -- public API: the caller names T, unknown by default
    json: async <T = unknown>() => JSON.parse(await text()) as T,
    text,
  };
}

export interface CookieFields {
  /** Cookie name. */
  name: string;
  /** Cookie value. */
  value: string;
  /** Unix timestamp in whole seconds. */
  expires?: number;
  /** HttpOnly flag. */
  httpOnly?: boolean;
  /** Secure flag. */
  secure?: boolean;
  /** SameSite attribute. */
  sameSite?: 'Strict' | 'Lax' | 'None';
}

/** `url`, or `domain` with an optional `path`, never both. */
export type Cookie = CookieFields &
  (
    | { url: string; domain?: never; path?: never }
    | { url?: never; domain: string; path?: string }
  );

/** Cookie filters are combined; strings match exactly, RegExp matches the field. */
export interface CookieFilter {
  name?: string | RegExp;
  domain?: string | RegExp;
  path?: string | RegExp;
}

export interface BrowserExpectation {
  /** Inverts the matcher. */
  readonly not: BrowserExpectation;
  /** Waits for the current URL to match; `ignoreCase` compares a string case-insensitively and adds the `i` flag to a RegExp, `false` removes it. */
  toHaveURL(expected: string | RegExp, options?: { ignoreCase?: boolean; timeout?: number }): Promise<void>;
  /** Waits for the current title to match. */
  toHaveTitle(expected: TextMatch, options?: { timeout?: number }): Promise<void>;
  /** Waits for the target's `class` attribute to match: a string is the whole normalized class list, a RegExp is tested against it. */
  toHaveClass(target: Locator, expected: TextMatch, options?: { timeout?: number }): Promise<void>;
}

/**
 * One tab of the browser the attempt drives: the attempt's own, one the app
 * opened, or one `browser.newTab` opened. The same tab is the same object for
 * the whole attempt.
 * @deprecated Use the tab as a screen: `context.screens()`, `context.waitForScreen()`, and `context.newScreen()` give a `WebScreen`. Removed no earlier than June 7, 2027.
 */
export interface BrowserTab {
  /** Returns the tab's current URL. */
  url(): Promise<string>;
  /** Returns the tab's current title. */
  title(): Promise<string>;
  /** Whether this is the active tab, the one `expect(context)`, the agent, and the browser's page methods act on. */
  isActive(): boolean;
  /** Whether the tab has closed. */
  isClosed(): boolean;
  /** Makes this the active tab. Rejects with `ACTION_FAILED` when it has closed. */
  activate(): Promise<void>;
  /**
   * Closes the tab. When it was the active tab, the tab that opened it becomes
   * active, else the open tab that was active most recently.
   */
  close(): Promise<void>;
}

/**
 * The deprecated `browser` fixture: the browser a context drives, showing
 * one active tab. Its members are on `context` itself (`context.goto()`,
 * `context.cookies()`), and `name` and `version` are in `context.metadata`
 * (`browser`, `version`).
 * Navigation, reads, `evaluate`, the keyboard and mouse, and
 * `expect(context)` act on the active tab, while `screen` stays on the first
 * one; cookies, routes, dialog handlers, `waitForResponse`, `waitForRequest`,
 * and `waitForDownload` cover the whole browser, every tab included. A tab the app opens (a `target="_blank"` link,
 * `window.open`) joins `tabs()` but does not become active on its own:
 * `waitForPopup` makes the tab its trigger opens active, and `activate`
 * any other. When the active tab closes, the tab that opened it is active
 * again.
 */
export interface Browser extends Expectable<BrowserExpectation> {
  /**
   * The browser the context drives, as the driver names it: the
   * `web({ browser })` value, and `chromium` for every browser the engine
   * attaches to over CDP (`connect`, a provider), whatever it is.
   */
  readonly name: BrowserName;
  /**
   * The version the running browser reports, such as `159.0.8154.6`: for
   * an attached or hosted one, what its CDP endpoint reports. The target's
   * `userAgent` does not change it.
   */
  readonly version: string;
  /** Navigates the active tab to an allowed URL. */
  goto(url: string, options?: GotoOptions): Promise<void>;
  /** Reloads the current document. */
  reload(options?: ActionOptions): Promise<void>;
  /** Navigates browser history back once. */
  back(options?: ActionOptions): Promise<void>;
  /** Navigates browser history forward once. */
  forward(options?: ActionOptions): Promise<void>;
  /** Returns the current URL. */
  url(): Promise<string>;
  /** Returns the current title. */
  title(): Promise<string>;
  /** Waits for the current URL to match. */
  waitForURL(url: string | RegExp, options?: { timeout?: number }): Promise<void>;
  /**
   * Creates a web-only CSS or XPath locator on the shown tab.
   * @deprecated Use `screen.locator()`, or a screen from `context.screens()`. Kept for scripts written before 0.27.
   */
  locator(selector: string): Locator;
  /**
   * Creates a screen query scope inside one iframe of the shown tab.
   * @deprecated Use `screen.frameLocator()`. Kept for scripts written before 0.27.
   */
  frameLocator(selector: string): FrameScreen;
  /** Evaluates trusted test code in the page: a function, or a string expression whose value is returned, called first if it is a function. */
  evaluate<T extends JsonValue>(fn: string | (() => T | Promise<T>)): Promise<T>;
  /** Evaluates trusted test code with one required JSON-safe argument. */
  evaluate<T extends JsonValue, Arg extends JsonValue>(
    fn: string | ((arg: Arg) => T | Promise<T>),
    arg: Arg,
  ): Promise<T>;
  /**
   * Adds a script every document runs before the page's own, from the next
   * navigation on: JavaScript source, a `{ path }` relative to the project
   * root, or a function.
   */
  addInitScript(script: string | { path: string } | (() => unknown)): Promise<void>;
  /** Adds an init script function called with one JSON argument. */
  addInitScript<Arg extends JsonValue>(script: (arg: Arg) => unknown, arg: Arg): Promise<void>;
  /** Adds an attempt-scoped network route, optionally narrowed to one HTTP method. */
  route(
    pattern: string | RegExp | RouteMatcher,
    handler: (route: WebRoute) => void | Promise<void>,
  ): Promise<void>;
  /**
   * Removes the routes registered with the same pattern: the same string or
   * `RegExp` source and flags, and the same method for a `{ method, url }`
   * pattern. It does not URL-match registered routes.
   */
  unroute(pattern: string | RegExp | RouteMatcher): Promise<void>;
  /** Removes all routes registered by this browser fixture, preserving the configured headers. */
  unrouteAll(): Promise<void>;
  /**
   * Waits for a response in any tab matching a URL pattern, a
   * `{ method, url }` matcher, or a predicate. The predicate runs per response
   * until one returns or resolves to a truthy value; throwing fails the wait
   * with the predicate's own error.
   */
  waitForResponse(
    pattern: string | RegExp | RouteMatcher | ((response: PageResponse) => boolean | Promise<boolean>),
    options?: { timeout?: number },
  ): Promise<PageResponse>;
  /**
   * Waits for a request from any tab matching a URL pattern, a
   * `{ method, url }` matcher, or a predicate, and resolves when the page sends
   * it before any response arrives. Predicate matching and errors work the
   * same way as in `waitForResponse`.
   */
  waitForRequest(
    pattern: string | RegExp | RouteMatcher | ((request: WebRequest) => boolean | Promise<boolean>),
    options?: { timeout?: number },
  ): Promise<WebRequest>;
  /**
   * Returns every cookie of the browser, or only those a request to `urls`
   * (one URL or several) would carry. A relative URL resolves against the
   * base URL.
   */
  cookies(urls?: string | readonly string[]): Promise<Cookie[]>;
  /** Sets cookies after URL validation. */
  setCookies(cookies: readonly Cookie[]): Promise<void>;
  /** Removes matching cookies only; without filters removes every cookie, preserving other storage. */
  clearCookies(options?: CookieFilter): Promise<void>;
  /** Sets the viewport size. */
  setViewport(size: { width: number; height: number }): Promise<void>;
  /**
   * Emulates CSS media features on every open tab and every tab opened after
   * them, the app's own included, for the rest of the attempt, as Playwright's
   * `page.emulateMedia` does: the page's `@media` rules and `matchMedia` both
   * read them. A feature left out keeps its value. Works before the first
   * navigation, so the page loads with them.
   */
  emulateMedia(media: WebMedia): Promise<void>;
  /**
   * Takes the browser offline or back online for the rest of the attempt:
   * every tab, every tab opened after, and the page's service workers.
   * Offline, a request that reaches the network fails as it does with no
   * connection, and `navigator.onLine` is `false`. A service worker can
   * still answer from its cache. Every attempt starts online.
   */
  setNetwork(state: 'online' | 'offline'): Promise<void>;
  /** Registers an attempt-scoped dialog handler and returns an unsubscribe function. */
  onDialog(handler: DialogHandler): Promise<() => Promise<void>>;
  /**
   * Returns the open tabs, in the order they opened.
   * @deprecated Use `context.screens()`. Removed no earlier than June 7, 2027.
   */
  tabs(): readonly BrowserTab[];
  /**
   * Runs a trigger and waits for the tab it opens, then resolves with that
   * tab once it is the active tab. The wait takes the first tab the app
   * opens after it starts, which can be one an earlier action opened whose
   * page loaded only now. Rejects with `ACTION_FAILED` when no tab opens
   * within the timeout, naming the page when a tab was still loading it.
   * @deprecated Use `context.waitForScreen()`, and `activate()` on the screen it gives when the agent or `context` must act on it. Removed no earlier than June 7, 2027.
   */
  waitForPopup(trigger: () => Promise<void>, options?: { timeout?: number }): Promise<BrowserTab>;
  /**
   * Opens a blank tab in the same browser context, sharing its cookies and storage, and makes it the active tab.
   * @deprecated Use `context.newScreen()`, and `activate()` on the screen it gives. Removed no earlier than June 7, 2027.
   */
  newTab(): Promise<BrowserTab>;
  /** Runs a trigger and waits for its download, in whichever tab it starts. */
  waitForDownload(
    trigger: () => Promise<void>,
    options?: { timeout?: number },
  ): Promise<{ path: string; absolutePath: string; suggestedFilename: string }>;
  /** Runs one trigger and waits for the requested number of completed downloads, in whichever tabs they start. */
  waitForDownloads(
    trigger: () => Promise<void>,
    options: { count: number; timeout?: number },
  ): Promise<readonly { path: string; absolutePath: string; suggestedFilename: string }[]>;
  /** Viewport-level keyboard, for whatever has focus. */
  readonly keyboard: {
    /** Sends one key. */
    press(key: string): Promise<void>;
    /** Holds one key until up; repeated down calls send a repeat event. */
    down(key: string): Promise<void>;
    /** Releases a held key. */
    up(key: string): Promise<void>;
    /** Types plain text. */
    type(text: string): Promise<void>;
  };
  /**
   * Direct pointer input from test code, independent of agent observations.
   * After CDP recovery, test code can read current geometry with `evaluate`
   * before starting a pointer sequence.
   */
  readonly mouse: {
    /** Moves the pointer. */
    move(x: number, y: number): Promise<void>;
    /** Scrolls the pointer wheel. */
    wheel(deltaX: number, deltaY: number): Promise<void>;
    /** Presses the primary pointer button. */
    down(): Promise<void>;
    /** Releases the primary pointer button. */
    up(): Promise<void>;
  };
  /**
   * The tools the active tab's page registers through WebMCP
   * (`document.modelContext`, `navigator.modelContext` on Firefox), read and
   * called from test code with no model involved. It covers the page's main
   * frame. Needs a browser with WebMCP: `web({ webmcp: true })`, or
   * `--enable-features=WebMCP` on a browser the engine attaches to, and a
   * page in a secure context; on a page without WebMCP both calls reject with
   * `UNSUPPORTED_CAPABILITY`. Names, descriptions, schemas, and results come
   * from the page, so treat them as untrusted input.
   */
  readonly webmcp: WebMcp;
  /**
   * Controls time in the attempt's pages, as Playwright's `page.clock` does:
   * `Date`, timers, and `requestAnimationFrame` in every tab and frame, the
   * ones the app opens included. It covers the whole browser, survives
   * navigation, `app.restart()`, and `app.clearState()`, and ends with the
   * attempt.
   */
  readonly clock: BrowserClock;
}

interface StoredRoute {
  readonly pattern: NormalizedRoutePattern;
  readonly pwHandler: (route: Route) => Promise<void>;
  readonly predicate: (url: URL) => boolean;
}

/** A saved download as `waitForDownload` and `waitForDownloads` return it. */
type DownloadedFile = { path: string; absolutePath: string; suggestedFilename: string };

type Options = { timeout?: number } | undefined;

/** The error a trigger threw, so a wait's translation keeps its classification: the trigger is test code. */
function keepTriggerFailure(failure: () => { cause: unknown } | undefined): (cause: unknown, label: string) => Error {
  return (cause, label) => {
    const trigger = failure();
    if (trigger !== undefined && Object.is(cause, trigger.cause)) throw cause;
    return translatePwError(cause, label);
  };
}

/**
 * What a trigger wait that failed throws: the trigger's own failure as it
 * was, else its timeout message when the call's budget ran out first.
 */
function timeoutUnlessTrigger(call: EngineCall, cause: unknown, triggerFailure: { cause: unknown } | undefined, timedOut: () => TestError): unknown {
  if (triggerFailure !== undefined && Object.is(cause, triggerFailure.cause)) return cause;
  return callTimedOut(call) ? timedOut() : cause;
}

/**
 * Runs `trigger` once and saves the first `count` downloads it starts, in
 * start order, into the handle's directory, and reports each as a
 * `download` event, a blob of the saved file, for the attempt's folder. One budget bounds the start,
 * completion and save of every file; on failure the unfinished downloads are
 * canceled and nothing is reported after it.
 */
async function collectDownloads(
  surface: PlaywrightSurface,
  call: EngineCall,
  trigger: () => Promise<void>,
  count: number,
  api: 'context.waitForDownload' | 'context.waitForDownloads',
): Promise<DownloadedFile[]> {
  const deadline = waitDeadline(call.timeoutMs);
  const waitMs = Math.round(deadline.remaining());
  const scope = new AbortController();
  const signal = AbortSignal.any([call.signal, scope.signal]);
  const started: Download[] = [];
  let triggerFailure: { cause: unknown } | undefined;
  let triggerMs: number | undefined;
  let finished = false;
  let stopListening = (): void => {};
  const timedOut = (): TestError => new TestError(
    'ACTION_FAILED',
    triggerMs === undefined
      ? `${api} exceeded its timeout of ${waitMs}ms`
      : started.length < count
        ? `${count === 1 ? 'no download' : `${started.length} of ${count} downloads`} started within ${waitMs}ms; the trigger resolved after ${triggerMs}ms`
        : `${count === 1 ? 'the download' : `${count} downloads`} did not finish within ${waitMs}ms`,
  );
  const requireOpen = (): void => {
    if (scope.signal.aborted || deadline.expired()) throw timedOut();
  };
  try {
    return await withTimeout(surface.guard({ ...call, signal }, 'download', async (currentOperation) => {
      requireOpen();
      const browserContext = surface.requireContext();
      const remote = surface.remoteDownloads();
      if (remote !== undefined) await saveDownloadsTo(browserContext, remote.dir, currentOperation.signal);
      requireOpen();
      let allStarted!: () => void;
      const received = new Promise<void>((resolve) => { allStarted = resolve; });
      const onDownload = (download: Download): void => {
        if (scope.signal.aborted || started.length === count) return;
        started.push(download);
        if (started.length === count) allStarted();
      };
      stopListening = onDownloads(browserContext, onDownload);
      const triggerStart = Date.now();
      try {
        await trigger();
      } catch (cause) {
        triggerFailure = { cause };
        throw cause;
      }
      triggerMs = Date.now() - triggerStart;
      await raceAbort(received, currentOperation.signal, 'download');
      const dir = await mkdtemp(path.join(surface.dir, 'download-'));
      const files: DownloadedFile[] = [];
      for (const [index, download] of started.entries()) {
        const suggestedFilename = download.suggestedFilename();
        const file = path.join(dir, `${String(index + 1)}-${sanitizeFilename(suggestedFilename)}`);
        if (remote === undefined) await saveLocally(download, file, surface.unservedDownloads());
        else await saveFromBrowser(download, remote, file, currentOperation.signal);
        if (currentOperation.signal.aborted) throw timedOut();
        files.push({ path: file, absolutePath: file, suggestedFilename });
      }
      // Every file is opened before any is reported, and none is once the wait gave up: a late one reports nothing into a later step.
      // The report reads a copy of its own, so a test that moves or deletes its file right away loses nothing.
      const copies = await mkdtemp(path.join(surface.dir, 'download-report-'));
      const opened: Blob[] = [];
      for (const [index, { absolutePath }] of files.entries()) {
        requireOpen();
        const copy = path.join(copies, path.basename(absolutePath) || String(index + 1));
        await copyFile(absolutePath, copy);
        opened.push(await openAsBlob(copy));
      }
      requireOpen();
      if (currentOperation.signal.aborted) throw timedOut();
      finished = true;
      for (const [index, { suggestedFilename }] of files.entries()) surface.emit({ type: 'download', data: opened[index]!, suggestedFilename });
      return files;
    }, keepTriggerFailure(() => triggerFailure), 'test-code'), deadline.remaining(), timedOut);
  } catch (cause) {
    throw timeoutUnlessTrigger(call, cause, triggerFailure, timedOut);
  } finally {
    // The owner closes even when a trigger never settles; late work cannot report a download.
    scope.abort();
    stopListening();
    if (!finished) {
      for (const download of started) void download.cancel().catch(() => undefined);
    }
  }
}

/**
 * Runs a trigger and waits for the tab it opens to become the active one.
 * The trigger is test code, so its errors keep their classification; the
 * wait for the tab is bounded apart from it. A timeout names the page a tab
 * was still loading, if any, as such a tab has no page to show yet.
 */
async function waitForTab(surface: PlaywrightSurface, call: EngineCall, trigger: () => Promise<void>): Promise<AttemptTab> {
  const api = 'browser.waitForPopup';
  const deadline = waitDeadline(call.timeoutMs);
  const waitMs = Math.round(deadline.remaining());
  const scope = new AbortController();
  let triggerFailure: { cause: unknown } | undefined;
  let triggerMs: number | undefined;
  let loading = (): string | undefined => undefined;
  const timedOut = (): TestError => {
    const url = loading();
    if (url !== undefined) return new TestError('ACTION_FAILED', `the tab the app opened did not load ${url} within ${waitMs}ms`);
    return new TestError(
      'ACTION_FAILED',
      triggerMs === undefined
        ? `${api} exceeded its timeout of ${waitMs}ms`
        : `no tab opened within ${waitMs}ms; the trigger resolved after ${triggerMs}ms`,
    );
  };
  try {
    return await withTimeout(surface.guard({ ...call, signal: AbortSignal.any([call.signal, scope.signal]) }, 'popup', async (current) => {
      const popup = surface.nextPopup(current.signal);
      ({ loading } = popup);
      const { opened } = popup;
      opened.catch(() => undefined);
      const triggerStart = Date.now();
      try {
        await trigger();
      } catch (cause) {
        triggerFailure = { cause };
        throw cause;
      }
      triggerMs = Date.now() - triggerStart;
      return await opened;
    }, keepTriggerFailure(() => triggerFailure), 'test-code'), deadline.remaining(), timedOut);
  } catch (cause) {
    throw timeoutUnlessTrigger(call, cause, triggerFailure, timedOut);
  } finally {
    scope.abort();
  }
}

/** One read of a matcher poll: whether the condition holds (undefined: not evaluable yet), and what was seen. */
interface BrowserSample {
  readonly matches: boolean | undefined;
  readonly observed: string;
}

/** What names one poll: the heading of its failure, and whether it is negated. */
interface PollCall {
  readonly name: string;
  readonly negated: boolean;
}

/**
 * Polls one browser condition until it holds, and fails with the last read a
 * little before the call's own timeout: the loop behind `expect(context)`
 * and `context.waitForURL`. Every read is bounded by what is left of the
 * poll, so a page that stops answering ends it at its own timeout.
 */
async function poll(call: EngineCall, what: PollCall, label: string, read: (call: EngineCall) => Promise<BrowserSample>): Promise<void> {
  const deadline = waitDeadline(call.timeoutMs);
  // pollCondition calls onTimeout only after a read completed, so a sample is always there.
  let last: BrowserSample | undefined;
  await pollCondition({
    deadline,
    signal: call.signal,
    negated: what.negated,
    evaluate: async () => {
      last = await read({ ...call, timeoutMs: Math.max(1, deadline.remaining()) });
      return last.matches;
    },
    onTimeout: (cause) =>
      new TestError(
        'ASSERTION_FAILED',
        `${what.name} failed\nexpected: ${what.negated ? 'not ' : ''}${label}\nobserved: ${last?.observed ?? 'nothing'}`,
        cause === undefined ? undefined : { cause },
      ),
  });
}

/** The `Browser` members that are deprecated on arrival, kept on the deprecated `browser` only: screens replace them on `context`. */
type DeprecatedBrowserMember = 'tabs' | 'newTab' | 'waitForPopup' | 'locator' | 'frameLocator';

/**
 * What a web context adds to `context`, flat: every `Browser` member but
 * `name` and `version`, which `context.metadata` holds, and the tab calls
 * `context.screens()`, `context.newScreen()`, and `context.waitForScreen()` replace.
 */
export type BrowserMembers = Omit<Browser, 'name' | 'version' | DeprecatedBrowserMember>;

/** What `context.metadata` reads on a web target. */
export interface WebMetadata {
  /** The browser the context drives, as `Browser.name` names it. */
  readonly browser: BrowserName;
  /** The version the running browser reports, as `Browser.version`. */
  readonly version: string;
}

/** What a web handle adds over a context: its flat members, its metadata, and the deprecated `browser` fixture. */
export interface WebBrowserParts {
  readonly members: BrowserMembers;
  readonly metadata: WebMetadata;
  readonly browser: Browser;
}

/** Builds what a web handle adds over a context: the members `context` and the deprecated `browser` share. */
export function createBrowser(surface: PlaywrightSurface, step: EngineStepFactory, resolveUrl: (url: string) => string, screen: Screen): WebBrowserParts {
  const { handlers } = surface;
  const routes: StoredRoute[] = [];
  /** One handle per tab, so the same tab is the same object for the context. */
  const tabHandles = new WeakMap<AttemptTab, BrowserTab>();
  /** The handle a test holds for one of the context's tabs. */
  const tabHandle = (tab: AttemptTab): BrowserTab => {
    const known = tabHandles.get(tab);
    if (known !== undefined) return known;
    const handle: BrowserTab = {
      url: step({ name: 'tab.url' }, (call) => surface.guard(call, 'url', async () => tab.page.url())),
      title: step({ name: 'tab.title' }, (call) => surface.guard(call, 'title', () => tab.page.title())),
      isActive: () => surface.shownTab() === tab,
      isClosed: () => tab.page.isClosed(),
      activate: step({ name: 'tab.activate' }, (call) => surface.showTab(tab, call)),
      close: step({ name: 'tab.close' }, (call) => surface.closeTab(tab, call)),
    };
    tabHandles.set(tab, handle);
    return handle;
  };

  /**
   * One checked clock call as a step. `pauseAt` is compared with the page
   * clock first: Playwright logs a call for the next documents before it
   * runs it, so a time it refused would still move them.
   */
  const clockStep = <Args extends unknown[]>(method: ClockCall['method'], label: ((...args: Args) => string) | undefined, build: (...args: Args) => ClockCall) => {
    const name = `context.clock.${method}`;
    return step<Args, void>({ name, ...(label === undefined ? {} : { label }) }, (call, ...args) => {
      const clockCall = build(...args);
      return surface.guard(call, name, async () => {
        if (clockCall.method === 'pauseAt' && clockCall.ms < ((await surface.clockNow()) ?? -Infinity)) throw pausedInThePast(name);
        await surface.clock(clockCall);
      }, (cause) => translateClockError(cause, name, clockCall.method));
    });
  };

  /** Unregisters the stored routes `match` selects, newest first. */
  const removeRoutes = async (match: (stored: StoredRoute) => boolean): Promise<void> => {
    for (let i = routes.length - 1; i >= 0; i -= 1) {
      const stored = routes[i]!;
      if (!match(stored)) continue;
      await surface.unroute(stored.predicate, stored.pwHandler);
      routes.splice(i, 1);
    }
  };

  /**
   * Relative URLs and URL matching need the configured base. Resolving the
   * empty reference yields the base itself, and raises `APP_URL_REQUIRED`
   * when there is none.
   */
  const baseHref = (): string => resolveUrl('');

  const currentUrl = (call: EngineCall): Promise<string> => surface.guard(call, 'url', (operation) => surface.onTab(operation, async ({ page }) => page.url()));
  const currentTitle = (call: EngineCall): Promise<string> => surface.guard(call, 'title', () => surface.requirePage().title());

  /** A navigation step of the shown tab: the test's budget unless its options name one. */
  const navigation = (name: 'reload' | 'back' | 'forward', run: (page: Page, call: EngineCall) => Promise<unknown>) =>
    step<[options?: ActionOptions], void>({ name: `context.${name}`, timeout: (options) => timeoutOption(options) ?? 'test' }, (call) =>
      surface.guard(call, 'navigation', (operation) => surface.navigating(operation, (page) => run(page, operation))));

  /**
   * What Playwright's waiter calls with each candidate of `waitForResponse`
   * or `waitForRequest`: the test's predicate over the candidate's view, or
   * the route pattern over its request's URL and method. The pattern compiles
   * here, before the wait, so an invalid glob fails before anything waits.
   */
  const waitMatcher = <Candidate, View>(
    wanted: NormalizedRoutePattern | ((view: View) => unknown),
    requestOf: (candidate: Candidate) => Request,
    failures: PredicateFailures,
  ): ((view: (candidate: Candidate) => View) => (candidate: Candidate) => boolean | Promise<boolean>) => {
    // The context also reports what a service worker fetches itself, which a page never saw: the wait is for a request of a page, in any tab.
    const ofPage = (candidate: Candidate): boolean => requestOf(candidate).serviceWorker() === null;
    if (typeof wanted === 'function') return (view) => (candidate) => ofPage(candidate) && failures.call(wanted, view(candidate));
    const { matches } = urlPattern(wanted.url, baseHref);
    return () => (candidate) => {
      const request = requestOf(candidate);
      return ofPage(candidate) && matches(request.url()) && routeMethodMatches(wanted, request.method());
    };
  };

  const readBody = step({ name: 'context.waitForResponse.body' }, (call, start: () => Promise<() => Promise<Buffer>>) => {
    const waitMs = Math.round(waitDeadline(call.timeoutMs).remaining());
    return raceAbort(
      withTimeout(start(), waitMs, () => new TestError('ACTION_FAILED', `waitForResponse: response body did not finish within ${waitMs}ms`)),
      call.signal,
      'waitForResponse body',
    );
  });

  /**
   * The `PageResponse` over one response a wait saw. Its body is read once,
   * when first asked for. While the wait runs, a read is bounded by
   * `waitSignal` only, since the wait's own timeout already bounds a predicate
   * that reads it; a read still pending when the wait ends is cancelled with
   * it, unless its response is the one the wait returns. `settle` starts
   * reading that response at once, while the browser still holds the body. A
   * read that starts after the wait is a step of its own on the action
   * budget: the wait's timeout bounds the match, never a body still
   * streaming in behind headers that already arrived.
   */
  const responseView = (response: Response, waitSignal: AbortSignal) => {
    let started: Promise<() => Promise<Buffer>> | undefined;
    let settled = false;
    const start = () =>
      (started ??= readResponseBody('waitForResponse', () => response.body(), () => response.request().failure()?.errorText));
    const read = async (): Promise<Buffer> => {
      if (!settled && !waitSignal.aborted) {
        const inWait = await raceAbort(start(), waitSignal, 'waitForResponse body').catch((cause: unknown) => {
          // The wait returned this response while the read was pending: it goes on as a read of that response.
          if (settled) return undefined;
          throw cause;
        });
        if (inWait) return inWait();
      }
      return (await readBody(start))();
    };
    const view: PageResponse = { ...webResponse(response, read), request: webRequest(response.request()) };
    return {
      response: view,
      settle(): PageResponse {
        settled = true;
        // Never rejects: `readResponseBody` keeps a failed read for the readers.
        void start();
        return view;
      },
    };
  };

  const expectation = (negated: boolean): BrowserExpectation => {
    const prefix = `expect.${negated ? 'not.' : ''}`;
    const what = (api: string): PollCall => ({ name: `${prefix}${api}`, negated });
    const validate = (api: string, options: object | undefined, keys: readonly string[] = ['timeout']): void => rejectUnknownOptions(`${prefix}${api}`, options, keys);
    return {
      get not() {
        return expectation(!negated);
      },
      toHaveURL: step<[expected: string | RegExp, options?: { ignoreCase?: boolean; timeout?: number }], void>(
        { name: `${prefix}toHaveURL`, kind: 'assertion', label: (expected) => String(expected), timeout: (_expected, options) => timeoutOption(options) ?? 'assertion' },
        async (call, expected, options) => {
          validate('toHaveURL', options, ['ignoreCase', 'timeout']);
          const ignoreCase = options?.ignoreCase;
          if (ignoreCase !== undefined && typeof ignoreCase !== 'boolean') {
            throw new TestError('INVALID_ARGUMENT', `${prefix}toHaveURL option ignoreCase must be a boolean`);
          }
          const target = baseHref();
          await poll(call, what('toHaveURL'), `URL ${describeExpectedUrl(expected, target)}${ignoreCase === true ? ' (ignoring case)' : ''}`, async (read) => {
            const url = await currentUrl(read);
            return { matches: urlMatches(url, expected, target, ignoreCase), observed: `URL ${url}` };
          });
        },
      ),
      toHaveTitle: step<[expected: TextMatch, options?: Options], void>(
        { name: `${prefix}toHaveTitle`, kind: 'assertion', label: (expected) => String(expected), timeout: (_expected, options) => timeoutOption(options) ?? 'assertion' },
        async (call, expected, options) => {
          validate('toHaveTitle', options);
          const pattern = toTextPattern(expected, { exact: true });
          await poll(call, what('toHaveTitle'), `title ${describePattern(pattern)}`, async (read) => {
            const title = await currentTitle(read);
            return { matches: matchesText(title, pattern), observed: `title ${JSON.stringify(title)}` };
          });
        },
      ),
      toHaveClass: step<[target: Locator, expected: TextMatch, options?: Options], void>(
        { name: `${prefix}toHaveClass`, kind: 'assertion', label: (_target, expected) => String(expected), timeout: (_target, _expected, options) => timeoutOption(options) ?? 'assertion' },
        async (call, target, expected, options) => {
          validate('toHaveClass', options);
          const pattern = toTextPattern(expected, { exact: true });
          await poll(call, what('toHaveClass'), `class ${describePattern(pattern)}`, async (read) => {
            let value: string | null | undefined;
            try {
              // A locator read takes the action timeout; the poll's deadline and verifier abort signal are the tighter bounds.
              value = await withTimeout(raceAbort(() => readClass(target), call.signal, 'class read'), read.timeoutMs, () => new EngineError('OPERATION_TIMEOUT', 'class read timed out', { retryable: false }));
            } catch (error) {
              if (isTestErrorCode(error, 'LOCATOR_NOT_FOUND')) return { matches: undefined, observed: 'no node' };
              throw error;
            }
            if (value === undefined) return { matches: undefined, observed: 'no node' };
            if (value === null) return { matches: false, observed: 'no class attribute' };
            return { matches: matchesText(value.trim().split(/\s+/).join(' '), pattern), observed: `class ${JSON.stringify(value)}` };
          });
        },
      ),
    };
  };

  /** One input step on the page shown, classified as input. */
  const input = <Args extends unknown[]>(name: string, label: ((...args: Args) => string) | undefined, send: (page: Page, ...args: Args) => Promise<void>) =>
    step<Args, void>({ name: `context.${name}`, ...(label === undefined ? {} : { label }) }, (call, ...args) =>
      surface.guard(call, name, () => send(surface.requirePage(), ...args), classifyInputError));

  const route = (pattern: string | RegExp | RouteMatcher, handler: (route: WebRoute) => void | Promise<void>, call: EngineCall): Promise<void> => {
    const wirePattern = toRoutePattern('context.route', pattern);
    const { matches } = urlPattern(wirePattern.url, baseHref);
    const predicate = (url: URL) => matches(url.href);
    /** `route.fetch`, bounded by the action timeout of the step that registered the route, as no step awaits a handler. */
    const fetchMs = call.timeoutMs;
    // Playwright never surfaces a throwing route handler to the test, so a
    // contract violation (no decision, two decisions) or a failing handler
    // goes out as the handle's error event, which fails the next step with its real cause.
    const handleRoute = async (pwRoute: Route): Promise<void> => {
      let decided = false;
      const request = pwRoute.request();
      // Noted before the abort, so a navigation it fails reads as aborted by the test.
      const abort = async (): Promise<void> => {
        surface.noteRouteAbort(request);
        await pwRoute.abort();
      };
      const decide = (name: string) => {
        if (decided) {
          throw new TestError('ACTION_FAILED', `route handler already decided; ${name} called twice`);
        }
        decided = true;
      };
      // Validation runs before `decide`, so a rejected option leaves the
      // request to the abort below. A Playwright call that fails after the
      // decision aborts too, rather than leaving the page's request pending.
      const decideWith = async (name: string, act: () => Promise<void>): Promise<void> => {
        decide(name);
        try {
          await act();
        } catch (cause) {
          await abort().catch(() => undefined);
          throw cause;
        }
      };
      const publicRoute: WebRoute = {
        request: webRequest(request),
        fetch: async (...args: unknown[]) => {
          requireNoArguments('route.fetch', args);
          const operation = { signal: AbortSignal.timeout(fetchMs), timeoutMs: fetchMs, origin: call.origin };
          return surface.guard(operation, 'route.fetch', async (currentOperation) => {
            const configured = surface.configuredHeaders(request.url());
            const response = await pwRoute.fetch({
              headers: { ...lowercaseNames(request.headers()), ...configured },
              timeout: currentOperation.timeoutMs,
              maxRedirects: 0,
            });
            try {
              return webResponse(response, await readResponseBody('route.fetch', () => response.body()));
            } finally {
              await response.dispose();
            }
          });
        },
        fulfill: async (response) => {
          const decision = parseFulfill(response, (file) => surface.projectPath(file));
          await decideWith('fulfill', () => pwRoute.fulfill({
            ...decision,
            ...(decision.json === undefined && decision.path === undefined && decision.body === undefined
              ? { body: '' }
              : {}),
          }));
        },
        continue: async (overrides) => {
          const { headers, ...decision } = parseContinue(overrides, request.url(), resolveUrl);
          // `continue` skips every route registered before this one, the
          // configured-headers route included, so it merges those headers itself.
          const configured = surface.configuredHeaders(decision.url ?? request.url());
          await decideWith('continue', () => pwRoute.continue({
            ...decision,
            ...(headers === undefined && configured === undefined
              ? {}
              : { headers: { ...lowercaseNames(headers ?? request.headers()), ...configured } }),
          }));
        },
        fallback: async (...args: unknown[]) => {
          requireNoArguments('route.fallback', args);
          await decideWith('fallback', () => pwRoute.fallback());
        },
        abort: async (...args: unknown[]) => {
          requireNoArguments('route.abort', args);
          await decideWith('abort', abort);
        },
      };
      try {
        await handler(publicRoute);
        if (!decided) {
          throw new TestError('ACTION_FAILED', 'route handler returned without calling fulfill, continue, fallback, or abort');
        }
      } catch (cause) {
        handlers.fail(cause instanceof Error ? cause : new TestError('ACTION_FAILED', `route handler failed: ${causeMessage(cause)}`));
        if (!decided) await abort().catch(() => undefined);
      }
    };
    // Tracked so `flush` waits for a handler still running.
    const pwHandler = (pwRoute: Route): Promise<void> => {
      // A route narrowed to another method steps aside for the routes
      // registered before it, exactly as if its URL predicate had not
      // matched: the request still reaches an older route, or the network.
      if (!routeMethodMatches(wirePattern, pwRoute.request().method())) {
        // Nothing awaits a route handler; a fallback that fails because the
        // page closed under the request is dropped, as the configured
        // headers route drops its own.
        return pwRoute.fallback().catch(() => undefined);
      }
      const work = handleRoute(pwRoute);
      handlers.track('route', work);
      return work;
    };
    return surface.guard(call, 'route', async () => {
      routes.push({ pattern: wirePattern, pwHandler, predicate });
      await surface.route(predicate, pwHandler);
    });
  };

  const resize = step<[size: ViewportSize], void>(
    { name: 'context.setViewport', viewport: (size) => ({ ...size, scale: surface.worker.settings.deviceScaleFactor ?? 1 }) },
    (call, size) => surface.guard(call, 'setViewport', () => surface.setViewport(size)),
  );

  const members: Omit<Browser, 'name' | 'version' | keyof Expectable<BrowserExpectation> | 'locator' | 'frameLocator'> = {
    ...pageMembers(surface, step, resolveUrl, 'context'),
    reload: navigation('reload', (page, call) => page.reload({ waitUntil: 'load', timeout: call.timeoutMs })),
    back: navigation('back', (page, call) => traverseHistory(page, 'back', surface.browserName, call)),
    forward: navigation('forward', (page, call) => traverseHistory(page, 'forward', surface.browserName, call)),
    title: step({ name: 'context.title' }, (call) => currentTitle(call)),
    waitForURL: step<[url: string | RegExp, options?: Options], void>(
      { name: 'context.waitForURL', label: (pattern) => patternLabel(pattern), verifies: true, timeout: (_url, options) => timeoutOption(options) ?? 'test' },
      async (call, url, options) => {
        rejectUnknownOptions('context.waitForURL', options, ['timeout']);
        // A string is a URL glob (`url-glob.ts`), printed resolved against the base URL when the wait fails.
        const { matches, label } = urlPattern(toTextPattern(url), baseHref);
        await poll(call, { name: 'context.waitForURL', negated: false }, `URL ${label}`, async (read) => {
          const current = await currentUrl(read);
          return { matches: matches(current), observed: `URL ${current}` };
        });
      },
    ),
    addInitScript: step({ name: 'context.addInitScript', label: (script) => initScriptLabel(script) }, async (call, script: unknown, ...rest: unknown[]) => {
      const source = await testInitScriptSource(script, rest.length === 0 ? undefined : { arg: rest[0] }, (file) => surface.projectPath(file));
      await surface.guard(call, 'addInitScript', () => surface.addInitScript(source));
    }) as Browser['addInitScript'],
    route: step<[pattern: string | RegExp | RouteMatcher, handler: (route: WebRoute) => void | Promise<void>], void>({ name: 'context.route', label: (pattern) => patternLabel(pattern) }, (call, pattern: string | RegExp | RouteMatcher, handler: (route: WebRoute) => void | Promise<void>) => route(pattern, handler, call)),
    unroute: step({ name: 'context.unroute', label: (pattern) => patternLabel(pattern) }, (call, pattern: string | RegExp | RouteMatcher) => {
      const wirePattern = toRoutePattern('context.unroute', pattern);
      return surface.guard(call, 'unroute', () => removeRoutes((stored) => routePatternsEqual(stored.pattern, wirePattern)));
    }),
    unrouteAll: step({ name: 'context.unrouteAll' }, (call) => surface.guard(call, 'unrouteAll', () => removeRoutes(() => true))),
    waitForResponse: step<[pattern: string | RegExp | RouteMatcher | ((response: PageResponse) => boolean | Promise<boolean>), options?: Options], PageResponse>(
      { name: 'context.waitForResponse', label: (pattern) => patternLabel(pattern), timeout: (_pattern, options) => timeoutOption(options) },
      (call, pattern: string | RegExp | RouteMatcher | ((response: PageResponse) => boolean | Promise<boolean>), options?: Options) => {
        rejectUnknownOptions('context.waitForResponse', options, ['timeout']);
        const failures = predicateFailures();
        const match = waitMatcher(toWaitPattern('context.waitForResponse', pattern), (response: Response) => response.request(), failures);
        const wait = { ...call, timeoutMs: waitDeadline(call.timeoutMs).remaining() };
        return surface.guard(wait, 'waitForResponse', async (currentOperation) => {
          // On the context: the tab that answers need not be the active one, as `screen` stays on the first.
          const browserContext = surface.requireContext();
          // Ends the body reads of the responses the wait passed over once it settles,
          // so a predicate still reading one stops instead of holding it for the context.
          const waited = new AbortController();
          const reads = AbortSignal.any([currentOperation.signal, waited.signal]);
          try {
            const view = viewOnce((response: Response) => responseView(response, reads));
            const response = await browserContext.waitForEvent('response', {
              predicate: match((candidate) => view(candidate).response),
              timeout: currentOperation.timeoutMs,
              signal: currentOperation.signal,
            });
            return view(response).settle();
          } finally {
            waited.abort();
          }
        }, failures.translate);
      },
    ),
    waitForRequest: step<[pattern: string | RegExp | RouteMatcher | ((request: WebRequest) => boolean | Promise<boolean>), options?: Options], WebRequest>(
      { name: 'context.waitForRequest', label: (pattern) => patternLabel(pattern), timeout: (_pattern, options) => timeoutOption(options) },
      (call, pattern: string | RegExp | RouteMatcher | ((request: WebRequest) => boolean | Promise<boolean>), options?: Options) => {
        rejectUnknownOptions('context.waitForRequest', options, ['timeout']);
        const failures = predicateFailures();
        const match = waitMatcher(toWaitPattern('context.waitForRequest', pattern), (request: Request) => request, failures);
        const wait = { ...call, timeoutMs: waitDeadline(call.timeoutMs).remaining() };
        return surface.guard(wait, 'waitForRequest', async (currentOperation) => {
          const view = viewOnce(webRequest);
          const request = await surface.requireContext().waitForEvent('request', {
            predicate: match(view),
            timeout: currentOperation.timeoutMs,
            signal: currentOperation.signal,
          });
          return view(request);
        }, failures.translate);
      },
    ),
    cookies: step({ name: 'context.cookies', label: cookieUrlsLabel }, (call, urls?: string | readonly string[]) => {
      const targets = resolveCookieUrls(urls, resolveUrl);
      return surface.guard(call, 'cookies', async () => {
        // The driver reads an empty list as no filter; a list that came out
        // empty must not widen to every site's cookies.
        const cookies = targets?.length === 0 ? [] : await surface.requireContext().cookies(targets);
        return cookies.map(
          (cookie): Cookie => ({
            name: cookie.name,
            value: cookie.value,
            domain: cookie.domain,
            path: cookie.path,
            ...(cookie.expires >= 0 ? { expires: Math.floor(cookie.expires) } : {}),
            httpOnly: cookie.httpOnly,
            secure: cookie.secure,
            ...(cookie.sameSite !== undefined ? { sameSite: cookie.sameSite } : {}),
          }),
        );
      });
    }),
    setCookies: step({ name: 'context.setCookies' }, (call, cookies: readonly Cookie[]) => {
      validateCookies(cookies);
      const scheme = new URL(baseHref()).protocol === 'https:' ? 'https' : 'http';
      // The harness's URL rule decides which cookie targets are admitted; a
      // domain cookie is checked as the origin it would be sent to. The rule
      // admits `about:blank` for navigation, which holds no cookie. A `url`
      // cookie is set on the URL the rule resolved, so a relative one lands
      // on the base URL the way `goto` would.
      const targets = cookies.map((cookie) => {
        const target = resolveCookieUrl(cookie.url === undefined ? `${scheme}://${cookie.domain.replace(/^\./, '')}` : cookie.url, resolveUrl);
        return cookie.url === undefined ? { domain: cookie.domain, path: cookie.path ?? '/' } : { url: target };
      });
      return surface.guard(call, 'setCookies', async () => {
        await surface.requireContext().addCookies(
          cookies.map((cookie, index) => ({
            name: cookie.name,
            value: cookie.value,
            ...targets[index]!,
            ...(cookie.expires !== undefined ? { expires: cookie.expires } : {}),
            ...(cookie.httpOnly !== undefined ? { httpOnly: cookie.httpOnly } : {}),
            ...(cookie.secure !== undefined ? { secure: cookie.secure } : {}),
            ...(cookie.sameSite !== undefined ? { sameSite: cookie.sameSite } : {}),
          })),
        );
      });
    }),
    clearCookies: step({ name: 'context.clearCookies' }, (call, options?: CookieFilter) => {
      rejectUnknownOptions('context.clearCookies', options, ['name', 'domain', 'path']);
      for (const field of ['name', 'domain', 'path'] as const) {
        const value = options?.[field];
        if (value !== undefined && typeof value !== 'string' && !(value instanceof RegExp)) {
          throw new TestError('INVALID_ARGUMENT', `context.clearCookies ${field} must be a string or RegExp`);
        }
      }
      return surface.guard(call, 'clearCookies', () => surface.requireContext().clearCookies(options));
    }),
    setViewport: (size) => resize(typeof size === 'object' && size !== null ? { width: size.width, height: size.height } : size),
    emulateMedia: step({ name: 'context.emulateMedia', label: (media) => mediaLabel(media) }, async (call, media: WebMedia) => {
      if (typeof media !== 'object' || media === null) {
        throw new TestError('INVALID_ARGUMENT', 'context.emulateMedia takes { colorScheme?, reducedMotion? }');
      }
      rejectUnknownOptions('context.emulateMedia', media, MEDIA_KEYS);
      for (const key of MEDIA_KEYS) {
        const problem = mediaProblem((name) => `context.emulateMedia({ ${name} })`, key, media[key]);
        if (problem !== undefined) throw new TestError('INVALID_ARGUMENT', problem);
      }
      // Read once, so a test that changes its object later changes nothing here.
      const requested = obj({ colorScheme: media.colorScheme, reducedMotion: media.reducedMotion });
      await surface.guard(call, 'emulateMedia', () => surface.emulateMedia(requested));
    }),
    setNetwork: step({ name: 'context.setNetwork', label: (state) => String(state) }, async (call, state: 'online' | 'offline') => {
      if (state !== 'online' && state !== 'offline') {
        throw new TestError('INVALID_ARGUMENT', `context.setNetwork takes "online" or "offline", got ${JSON.stringify(state)}`);
      }
      await surface.guard(call, 'setNetwork', () => surface.setOffline(state === 'offline'));
    }),
    // A step, so the registration is recorded as `context.onDialog`.
    onDialog: step({ name: 'context.onDialog' }, async (_call, handler: DialogHandler) => {
      const unsubscribe = surface.dialogs.add(handler);
      return async () => unsubscribe();
    }),
    tabs: () => surface.tabs().map(tabHandle),
    waitForPopup: step(
      { name: 'browser.waitForPopup', timeout: (_trigger, options) => timeoutOption(options) },
      async (call, trigger: () => Promise<void>, options?: Options) => {
        rejectUnknownOptions('browser.waitForPopup', options, ['timeout']);
        return tabHandle(await waitForTab(surface, call, trigger));
      },
    ),
    newTab: step({ name: 'browser.newTab' }, async (call) => tabHandle(await surface.newTab(call))),
    waitForDownload: step(
      { name: 'context.waitForDownload', timeout: (_trigger, options) => timeoutOption(options) },
      async (call, trigger: () => Promise<void>, _options?: Options) => {
        const [file] = await collectDownloads(surface, call, trigger, 1, 'context.waitForDownload');
        return file!;
      },
    ),
    waitForDownloads: step(
      { name: 'context.waitForDownloads', timeout: (_trigger, options) => timeoutOption(options) },
      (call, trigger: () => Promise<void>, options: { count: number; timeout?: number }) => {
        rejectUnknownOptions('context.waitForDownloads', options, ['count', 'timeout']);
        const count = options?.count;
        if (!Number.isSafeInteger(count) || count < 1) {
          throw new TestError('INVALID_ARGUMENT', 'waitForDownloads: count must be a positive safe integer');
        }
        return collectDownloads(surface, call, trigger, count, 'context.waitForDownloads');
      },
    ),
    keyboard: {
      down: input('keyboard.down', (key: string) => key, (page, key) => page.keyboard.down(key)),
      up: input('keyboard.up', (key: string) => key, (page, key) => page.keyboard.up(key)),
      press: input('keyboard.press', (key: string) => key, (page, key) => page.keyboard.press(key)),
      type: input('keyboard.type', (text: string) => `${text.length} chars`, (page, text) => page.keyboard.type(text)),
    },
    mouse: {
      move: input('mouse.move', undefined, (page, x: number, y: number) => page.mouse.move(x, y)),
      wheel: input('mouse.wheel', undefined, (page, deltaX: number, deltaY: number) => page.mouse.wheel(deltaX, deltaY)),
      down: input('mouse.down', undefined, (page) => page.mouse.down()),
      up: input('mouse.up', undefined, (page) => page.mouse.up()),
    },
    webmcp: createWebMcp(surface, step),
    // Steps, so an argument a check refuses rejects like a failed call.
    clock: {
      install: clockStep('install', (value) => clockInstallLabel(value), (options?: { time?: number | string | Date }) => {
        rejectUnknownOptions('context.clock.install', options, ['time']);
        const time = options?.time;
        return { method: 'install', ms: time === undefined ? Date.now() : clockTime('context.clock.install', time) };
      }),
      fastForward: clockStep('fastForward', (value) => clockTicksLabel(value), (ticks: number | string) => ({ method: 'fastForward', ms: clockTicks('context.clock.fastForward', ticks) })),
      runFor: clockStep('runFor', (value) => clockTicksLabel(value), (ticks: number | string) => ({ method: 'runFor', ms: clockTicks('context.clock.runFor', ticks) })),
      pauseAt: clockStep('pauseAt', (value) => clockTimeLabel(value), (time: number | string | Date) => ({ method: 'pauseAt', ms: clockTime('context.clock.pauseAt', time) })),
      resume: clockStep('resume', undefined, () => ({ method: 'resume' })),
      setFixedTime: clockStep('setFixedTime', (value) => clockTimeLabel(value), (time: number | string | Date) => ({ method: 'setFixedTime', ms: clockTime('context.clock.setFixedTime', time) })),
      setSystemTime: clockStep('setSystemTime', (value) => clockTimeLabel(value), (time: number | string | Date) => ({ method: 'setSystemTime', ms: clockTime('context.clock.setSystemTime', time) })),
    },
  };
  const metadata: WebMetadata = {
    get browser() {
      return surface.browserIdentity().name;
    },
    get version() {
      return surface.browserIdentity().version;
    },
  };
  const browser = expectable(
    {
      get name() {
        return metadata.browser;
      },
      get version() {
        return metadata.version;
      },
      ...members,
      ...selectorMembers(screen, 'browser'),
    },
    () => expectation(false),
  );
  const { tabs: _tabs, newTab: _newTab, waitForPopup: _waitForPopup, ...contextMembers } = members;
  return { members: expectable(contextMembers, () => expectation(false)), metadata, browser };
}

/**
 * The class attribute of one match, `undefined` while nothing matches. A
 * read waits for its match until the action timeout, so the poll samples
 * absence first: a node that never arrives stays an assertion failure.
 */
async function readClass(target: Locator): Promise<string | null | undefined> {
  if ((await target.count()) === 0) return undefined;
  return target.getAttribute('class');
}
