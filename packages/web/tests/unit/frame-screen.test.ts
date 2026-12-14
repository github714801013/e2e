/**
 * `screen.frameLocator` returns a frame-scoped screen that keeps the web-only
 * escape hatches: `locator` for an unnamed control inside the frame and
 * `frameLocator` for a frame nested in it. Both compose the same `frame`
 * node every query in that scope compiles through. `screen.locator` with
 * `within` scopes its selector under another locator's expression.
 */

import { describe, expect, it } from 'vitest';
import type { LocatorExpression } from '@e2e-dev/core/engine';
import type { Locator } from 'e2e';
import { createScreen, locatorInternals, type ScreenContext } from '@e2e-dev/core/lib/locator/screen';
import { screenMembers, selectorMembers } from '../../src/page-members.ts';
import type { PlaywrightSurface } from '../../src/surface.ts';
import { testScreen, testStep } from '../helpers/harness.ts';

/** A core screen with the web members on it, over its own engine session; building a locator reaches neither the engine nor the page. */
function webScreen() {
  const screen = createScreen({ engine: { session: {}, screen: undefined } } as unknown as ScreenContext);
  const members = screenMembers({} as PlaywrightSurface, screen, testStep(), () => 'http://app.test/');
  return { screen, members };
}

const expressionOf = (locator: Locator): LocatorExpression => {
  const internals = locatorInternals(locator);
  if (internals === undefined) throw new Error('not a locator e2e made');
  return internals.expression;
};

const role = (value: string): LocatorExpression => ({ kind: 'query', query: { kind: 'role', value: { kind: 'string', value, exact: true } } });

describe('frame screen', () => {
  it('rejects an empty selector at every level', () => {
    const { members } = webScreen();
    const frame = members.frameLocator('#result');
    expect(() => members.frameLocator('')).toThrow(/screen\.frameLocator\(\) requires a nonempty selector/);
    expect(() => members.locator('')).toThrow(/screen\.locator\(\) requires a nonempty selector/);
    expect(() => frame.locator('')).toThrow(/^locator\(\) requires a nonempty selector/);
    expect(() => frame.frameLocator('')).toThrow(/^frameLocator\(\) requires a nonempty selector/);
  });

  it("scopes screen.locator within another locator, keeping that locator's frame", () => {
    const { members } = webScreen();
    const row = members.frameLocator('#grid').getByRole('row');
    expect(expressionOf(members.locator('td.price', { within: row }))).toEqual({
      kind: 'custom', type: 'selector', value: 'td.price',
      scope: { kind: 'custom', type: 'frame', value: '#grid', source: role('row') },
    });
    expect(expressionOf(members.locator('td', { within: undefined } as never))).toEqual({ kind: 'custom', type: 'selector', value: 'td' });
  });

  it('refuses an unknown option and a locator passed as the options', () => {
    const { members } = webScreen();
    const row = members.locator('tr');
    expect(() => members.locator('td', { scope: row } as never)).toThrowError(expect.objectContaining({ code: 'INVALID_LOCATOR' }));
    // A real locator is a class instance, not a plain options object.
    expect(() => members.locator('td', row as never)).toThrowError(
      expect.objectContaining({ code: 'INVALID_LOCATOR', message: 'screen.locator options must be a plain object' }),
    );
  });

  it('refuses a within that is no locator e2e made', () => {
    const { members } = webScreen();
    expect(() => members.locator('td', { within: { tap: () => undefined } as never })).toThrowError(expect.objectContaining({ code: 'INVALID_LOCATOR' }));
    // A locator of another session would act through that session's engine.
    const foreign = webScreen().members.locator('tr');
    expect(() => members.locator('td', { within: foreign })).toThrowError(
      expect.objectContaining({ code: 'INVALID_LOCATOR', message: expect.stringContaining('screen.locator({ within }) requires a locator made by this screen') }),
    );
  });

  it('keeps the deprecated browser selector queries, named as browser calls', () => {
    const browser = selectorMembers(testScreen(), 'browser');
    expect(expressionOf(browser.locator('td'))).toEqual({ kind: 'custom', type: 'selector', value: 'td' });
    expect(expressionOf(browser.frameLocator('#grid').locator('td'))).toEqual({
      kind: 'custom', type: 'frame', value: '#grid', source: { kind: 'custom', type: 'selector', value: 'td' },
    });
    expect(() => browser.locator('')).toThrow(/browser\.locator\(\) requires a nonempty selector/);
    expect(() => browser.frameLocator('')).toThrow(/browser\.frameLocator\(\) requires a nonempty selector/);
  });

  it("refuses a frame's locator() any options, rather than drop a within", () => {
    const { members } = webScreen();
    const frame = members.frameLocator('#grid');
    const call = frame.locator as (selector: string, options: unknown) => unknown;
    expect(() => call('td', { within: frame.getByRole('row') })).toThrowError(
      expect.objectContaining({ code: 'INVALID_LOCATOR', message: expect.stringContaining('screen.locator(selector, { within })') }),
    );
    expect(expressionOf(frame.locator('td'))).toEqual({ kind: 'custom', type: 'frame', value: '#grid', source: { kind: 'custom', type: 'selector', value: 'td' } });
  });
});
