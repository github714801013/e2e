/**
 * `browser.name` and `browser.version` against real browsers: the name is
 * the engine the target drives, and the version is the one the running
 * browser reports, checked against what its own page says, for a launched
 * browser and for one attached over CDP. Firefox and WebKit run where
 * Playwright's builds are installed.
 */

import { existsSync } from 'node:fs';
import { firefox, webkit } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, BrowserName, WebEngine, WebOptions } from '../../src/index.ts';
import type { PlaywrightSurface } from '../../src/surface.ts';
import { startFixtureApp, type FixtureApp } from '../helpers/fixture-app.ts';
import { closeRemoteChrome, launchRemoteChrome, type RemoteChrome } from '../helpers/cdp-host.ts';
import { appAt, browserOf, call, openHandle, startWorker, testScreen, testStep, type OpenedHandle } from '../helpers/harness.ts';
import type { WebWorker } from '../../src/worker.ts';

/** What the page itself knows of its browser's version: the full one on Chromium, the user agent's elsewhere. */
function pageVersion(browser: Browser): Promise<string> {
  return browser.evaluate(async () => {
    const data = (navigator as Navigator & {
      userAgentData?: { getHighEntropyValues(hints: string[]): Promise<{ fullVersionList: { brand: string; version: string }[] }> };
    }).userAgentData;
    if (data === undefined) return navigator.userAgent;
    const { fullVersionList } = await data.getHighEntropyValues(['fullVersionList']);
    return fullVersionList.map((entry) => `${entry.brand}/${entry.version}`).join(' ');
  });
}

let app: FixtureApp;

beforeAll(async () => {
  app = await startFixtureApp();
});

afterAll(async () => {
  await app.close();
});

/** One worker of an engine built from some options, and the handle a test runs on. */
interface Running {
  readonly engine: WebEngine;
  readonly worker: WebWorker;
  readonly opened: OpenedHandle;
}

/** `context.browser` over `handle`. */
function fixtureOf(handle: PlaywrightSurface): Browser {
  return browserOf(handle, [], { action: 30_000, test: 30_000 });
}

/** Runs `body` on one handle of a worker of an engine built from `options`, then disposes the worker. */
async function withBrowser(options: WebOptions, body: (browser: Browser, running: Running) => Promise<void>): Promise<void> {
  const { engine, worker } = await startWorker(options, { app: appAt(`${app.url}/`) });
  try {
    const opened = await openHandle(worker);
    try {
      await body(fixtureOf(opened.handle), { engine, worker, opened });
    } finally {
      await opened.close();
    }
  } finally {
    await worker.dispose({ signal: AbortSignal.timeout(30_000) });
  }
}

const browsers: readonly { name: BrowserName; installed: boolean; inPage: (version: string) => string }[] = [
  { name: 'chromium', installed: true, inPage: (version) => `/${version}` },
  { name: 'firefox', installed: existsSync(firefox.executablePath()), inPage: (version) => `Firefox/${version.split('.')[0]}.` },
  { name: 'webkit', installed: existsSync(webkit.executablePath()), inPage: (version) => `Version/${version}` },
];

describe.each(browsers)('browser identity in $name', ({ name, installed, inPage }) => {
  it.skipIf(!installed)('names the engine and reports the version the page itself reports', async () => {
    await withBrowser({ browser: name }, async (browser) => {
      // Before any page opens: a test skips on the browser first.
      expect(browser.name).toBe(name);
      expect(browser.version).toMatch(/^\d+(\.\d+)+$/);
      await browser.goto('/');
      expect(await pageVersion(browser)).toContain(inPage(browser.version));
    });
  }, 60_000);

  it.skipIf(!installed)('keeps the real version when the target overrides the user agent', async () => {
    let real = '';
    await withBrowser({ browser: name }, async (browser) => { real = browser.version; });
    await withBrowser({ browser: name, userAgent: 'Custom/1.0' }, async (browser, { opened }) => {
      await browser.goto('/');
      expect(await browser.evaluate(() => navigator.userAgent)).toBe('Custom/1.0');
      expect(browser.version).toBe(real);
      expect(browser.name).toBe(name);
      await expect(opened.handle.info(call())).resolves.toEqual({ browser: `${name} ${real}`, 'user agent': 'Custom/1.0' });
    });
  }, 60_000);
});

describe('browser identity over CDP', () => {
  let chrome: RemoteChrome;

  beforeAll(async () => {
    chrome = await launchRemoteChrome();
  }, 60_000);

  afterAll(async () => {
    if (chrome !== undefined) await closeRemoteChrome(chrome);
  });

  it('reports the attached browser by what its own DevTools endpoint reports', async () => {
    const { port } = new URL(chrome.endpoint);
    const reported = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json() as { Browser: string };
    await withBrowser({ connect: { cdpEndpoint: () => chrome.endpoint } }, async (browser) => {
      expect(browser.name).toBe('chromium');
      expect(reported.Browser.split('/')[1]).toBe(browser.version);
    });
  }, 60_000);
});

describe('what a handle adds to context', () => {
  it('puts the browser members on context flat, names the browser in metadata, and keeps browser as the deprecated alias', async () => {
    await withBrowser({}, async (browser, { opened }) => {
      const extension = opened.handle.extend(testStep(), testScreen());
      const members: Record<string, unknown> = { ...extension.context };
      expect(typeof members['goto']).toBe('function');
      expect(typeof members['cookies']).toBe('function');
      expect(members).not.toHaveProperty('name');
      expect(members).not.toHaveProperty('version');
      expect(members).not.toHaveProperty('locator');
      expect(members).not.toHaveProperty('frameLocator');
      expect(typeof extension.aliases?.browser.locator).toBe('function');
      expect(typeof extension.aliases?.browser.frameLocator).toBe('function');
      expect({ ...extension.metadata }).toEqual({ browser: browser.name, version: browser.version });
      expect(extension.aliases?.browser.name).toBe('chromium');
      // `expect(context)` and `expect(browser)` reach the same matchers.
      const brand = Symbol.for('e2e.expectation.v1');
      expect(Object.keys(Reflect.get(extension.context!, brand) as object).toSorted()).toEqual(Object.keys(Reflect.get(browser, brand) as object).toSorted());
    });
  }, 60_000);
});

describe('browser identity outside its handle', () => {
  it('is INVALID_STATE once the handle closed, not a stale answer', async () => {
    await withBrowser({}, async (browser, { opened }) => {
      expect(browser.version).not.toBe('');
      await opened.close();
      expect(() => browser.name).toThrow(expect.objectContaining({ code: 'INVALID_STATE' }));
      expect(() => browser.version).toThrow(expect.objectContaining({ code: 'INVALID_STATE' }));
    });
  }, 60_000);

  it('stays INVALID_STATE on a fixture kept while the next handle runs, whose browser is not its own', async () => {
    await withBrowser({}, async (browser, { opened, worker }) => {
      await opened.close();
      const next = await openHandle(worker);
      try {
        expect(() => browser.name).toThrow(expect.objectContaining({ code: 'INVALID_STATE' }));
        expect(() => browser.version).toThrow(expect.objectContaining({ code: 'INVALID_STATE' }));
        expect(fixtureOf(next.handle).version).toMatch(/^\d+(\.\d+)+$/);
      } finally {
        await next.close();
      }
    });
  }, 60_000);

  it('is INVALID_STATE on a fixture first made after its handle closed, while the next one runs', async () => {
    await withBrowser({}, async (_browser, { opened, worker }) => {
      await opened.close();
      const next = await openHandle(worker);
      try {
        const late = fixtureOf(opened.handle);
        expect(() => late.name).toThrow(expect.objectContaining({ code: 'INVALID_STATE' }));
        expect(() => late.version).toThrow(expect.objectContaining({ code: 'INVALID_STATE' }));
      } finally {
        await next.close();
      }
    });
  }, 60_000);
});
