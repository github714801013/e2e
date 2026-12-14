/** Compile-time assertions for `screen.locator(selector, { within })`, a web-only scope that stays off shared types. */
import type { Locator } from '@e2e-dev/core';
import type { Browser, FrameScreen, WebScreen } from '../../src/index.ts';

declare const browser: Browser;
declare const frame: FrameScreen;
declare const screen: WebScreen;

const row: Locator = screen.getByRole('row', { name: 'Ada' });
void (screen.locator('td.price', { within: row }) satisfies Locator);
void screen.locator('td', { within: frame.getByRole('row').filter({ hasText: 'Ada' }).first() });
void (screen.frameLocator('#pay').locator('input') satisfies Locator);

// @ts-expect-error within takes a locator, not a selector string.
void screen.locator('td', { within: 'tr' });
// @ts-expect-error a frame's locator has no within: the scope locator already names its frame.
void frame.locator('td', { within: row });
// @ts-expect-error the shared Locator gets no CSS chaining, so page objects stay portable.
void row.locator('td');
// The deprecated browser fixture keeps the pre-0.27 selector queries.
void (browser.locator('td') satisfies Locator);
void (browser.frameLocator('#pay').locator('input') satisfies Locator);
