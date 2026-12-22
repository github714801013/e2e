/**
 * A test's reported source is where the test file declared it. The runner
 * reads it off a stack whose frames for its own code, once source-mapped,
 * point at `src/` while the running module lives in `dist/`; those frames must
 * never win, and neither may a project helper that wraps `test()`. The built
 * CLI is spawned because a vitest fork reports raw transformed positions,
 * while a plain Node process maps them as users see.
 */

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import type { Report } from '../../src/index.ts';
import { createProject } from '../helpers/run-project.ts';

const execFileAsync = promisify(execFile);
const CLI = fileURLToPath(new URL('../../dist/cli/bin.js', import.meta.url));

const CONFIG = `import { defineEngine } from 'e2e/engine';

export default {
  targets: [
    {
      name: 'fake',
      engine: defineEngine({
        name: 'fake',
        version: '1',
        platform: 'custom',
        start: async () => ({ open: async () => ({ observe: async () => snapshot([]), dispose: async () => undefined }), dispose: async () => undefined }),
      }),
    },
  ],
  output: '.e2e',
  cache: 'off',
};
`;

const DIRECT = `import { test } from 'e2e';

test('declares its source', async () => {});
`;

/** A project helper every test goes through, as suites with shared setup have. */
const HELPER = `import { test } from 'e2e';

export function dashboardTest(title: string, body: () => Promise<void>) {
  return test(title, async () => {
    await body();
  });
}
`;

const WRAPPED = `import { dashboardTest } from '../support/test.ts';

dashboardTest('declares its source through a helper', async () => {});
`;

const SHARED = `import { test } from 'e2e';

test('declares its source in an imported module', async () => {});
`;

const IMPORTS_SHARED = `import './shared/declarations.ts';
`;

describe('test source location', () => {
  const project = createProject({
    'e2e.config.ts': CONFIG,
    'support/test.ts': HELPER,
    'tests/direct.e2e.ts': DIRECT,
    'tests/wrapped.e2e.ts': WRAPPED,
    'tests/imports-shared.e2e.ts': IMPORTS_SHARED,
    'tests/shared/declarations.ts': SHARED,
  });
  let report: Report;

  afterAll(() => {
    project.cleanup();
  });

  const sourceOf = (title: string) => {
    const result = report.run.results.find((candidate) => candidate.titlePath.at(-1) === title);
    expect(result, title).toBeDefined();
    return result!.source;
  };

  it('runs the project once with source maps as users see them', async () => {
    const outcome = await execFileAsync(process.execPath, [CLI, 'run'], {
      cwd: project.dir,
      env: { ...process.env, CI: '' },
    }).catch((error: { stdout?: string; stderr?: string }) => error);
    report = JSON.parse(
      readFileSync(path.join(project.dir, '.e2e', 'report.json'), 'utf8'),
    ) as Report;
    expect(report.run.status, `${outcome.stdout ?? ''}${outcome.stderr ?? ''}`).toBe('passed');
    expect(report.run.results).toHaveLength(3);
  });

  it('points at the test() call in the test file, not at the runner', () => {
    expect(sourceOf('declares its source')).toEqual({
      file: 'tests/direct.e2e.ts',
      line: 3,
      column: 1,
    });
  });

  it('points at the helper call in the test file, not inside the helper', () => {
    expect(sourceOf('declares its source through a helper')).toEqual({
      file: 'tests/wrapped.e2e.ts',
      line: 3,
      column: 1,
    });
  });

  it('points into an imported module that declares the test itself', () => {
    expect(sourceOf('declares its source in an imported module')).toEqual({
      file: 'tests/shared/declarations.ts',
      line: 3,
      column: 1,
    });
  });

  it('selects the test a file:line positional names by that mapped line, in any positional form', async () => {
    const env = { ...process.env, CI: '' };
    const listed = await execFileAsync(
      process.execPath,
      [CLI, 'list', '--reporter', 'json', 'tests/direct.e2e.ts:3', 'wrapped:3'],
      { cwd: project.dir, env },
    );
    const { pairs } = JSON.parse(listed.stdout) as { pairs: { title: string }[] };
    expect(pairs.map((pair) => pair.title)).toEqual(['declares its source', 'declares its source through a helper']);

    const missed = await execFileAsync(process.execPath, [CLI, 'list', 'tests/direct.e2e.ts:2'], { cwd: project.dir, env }).then(
      (): never => {
        throw new Error('expected the list to fail');
      },
      (error: { code?: number; stderr?: string }) => error,
    );
    expect(missed.code).toBe(2);
    expect(missed.stderr).toContain(
      'NO_TESTS: 1 tests were collected but none is runnable: 1 not declared at a line a positional named: tests/direct.e2e.ts:2 names no test (declared at line 3); pass --pass-with-no-tests to allow this',
    );

    // A test the file registers from an imported module is declared there; line 3 of the importer names nothing.
    const imported = await execFileAsync(process.execPath, [CLI, 'list', 'tests/imports-shared.e2e.ts:3'], { cwd: project.dir, env }).then(
      (): never => {
        throw new Error('expected the list to fail');
      },
      (error: { code?: number; stderr?: string }) => error,
    );
    expect(imported.code).toBe(2);
    expect(imported.stderr).toContain('tests/imports-shared.e2e.ts:3 names no test (the file declares no test itself)');
  });
});

/** A helper that declares a whole group, so the test file's frame is the outermost of a deep stack. */
const GROUP_HELPER = `import { test } from 'e2e';

export function crud(names: string[]) {
  test.describe('crud', () => {
    test('lists', async () => {});
    test.each(names)('creates %s', async () => {});
    test.for(names)('deletes %s', async () => {});
  });
}
`;

const GROUPED = `import { crud } from '../support/crud.ts';

crud(['a task', 'a project']);
`;

describe('test source location of test.each and test.for rows', () => {
  const project = createProject({
    'e2e.config.ts': CONFIG,
    'support/crud.ts': GROUP_HELPER,
    'tests/grouped.e2e.ts': GROUPED,
  });

  afterAll(() => {
    project.cleanup();
  });

  it('points every row at the helper call in the test file, as it does a plain test beside them', async () => {
    const outcome = await execFileAsync(process.execPath, [CLI, 'run'], {
      cwd: project.dir,
      env: { ...process.env, CI: '' },
    }).catch((error: { stdout?: string; stderr?: string }) => error);
    const report = JSON.parse(readFileSync(path.join(project.dir, '.e2e', 'report.json'), 'utf8')) as Report;
    expect(report.run.status, `${outcome.stdout ?? ''}${outcome.stderr ?? ''}`).toBe('passed');
    expect(report.run.results.map((result) => [result.titlePath.at(-1), result.source])).toEqual(
      ['lists', 'creates a task', 'creates a project', 'deletes a task', 'deletes a project'].map((title) => [
        title,
        { file: 'tests/grouped.e2e.ts', line: 3, column: 1 },
      ]),
    );
  });
});

/**
 * A row table that wraps onto more lines. V8 places a curried call such as
 * `test.each(rows)(title, fn)` at its second call, the `])(` line, so the row
 * must take the line its first call opens on, and so must a table kept and
 * called later in the same scope. A `skipIf` or `runIf` registrar keeps the
 * line of each call, wrapped condition or not.
 */
const WRAPPING = `import { test } from 'e2e';
import { onlyHere } from '../support/only.ts';

test.each([
  ['a'],
  ['b'],
])('row %s', async () => {});

test.skipIf(
  false,
)('wrapped condition', async () => {});

test.for([
  ['c'],
])
('own line %s', async () => {});

const kept = test.runIf(true);
kept('kept first', async () => {});
kept('kept second', async () => {});
const get = () => kept;
get()('through a getter', async () => {});
(0, kept)('through a comma', async () => {});

onlyHere('from a support module', async () => {});

const rows = () => test.for([['d']]);
rows()('from a factory %s', async () => {});

test.each([
  [/a\\)/.source],
])('regex %s', async () => {});

test.each([
  ['e'],
])?.('optional %s', async () => {});

const wrap = (registrar: typeof kept) => registrar;
wrap(
  test.runIf(true),
)('through a helper', async () => {});
wrap(
  test.runIf(true),
).bind(null)('through a helper and bind', async () => {});
const table = test.each([
  ['g'],
]);
table('kept table %s', async () => {});
`;

/** The same wrapped table with a carriage return alone ending each line, which ECMAScript counts as a line break. */
const CARRIAGE_RETURNS = "import { test } from 'e2e';\r\rtest.each([\r  ['f'],\r])('cr %s', async () => {});\r";

const ONLY = `import { test } from 'e2e';

export const onlyHere = test.runIf(true);
`;

describe('test source location of a call that wraps onto more lines', () => {
  const project = createProject({
    'e2e.config.ts': CONFIG,
    'support/only.ts': ONLY,
    'tests/wrapping.e2e.ts': WRAPPING,
    'tests/carriage-returns.e2e.ts': CARRIAGE_RETURNS,
  });
  const env = { ...process.env, CI: '' };

  afterAll(() => {
    project.cleanup();
  });

  it('points a wrapped test.each at the line its call opens on, and a skipIf or runIf registrar at each call', async () => {
    const outcome = await execFileAsync(process.execPath, [CLI, 'run'], { cwd: project.dir, env }).catch(
      (error: { stdout?: string; stderr?: string }) => error,
    );
    const report = JSON.parse(readFileSync(path.join(project.dir, '.e2e', 'report.json'), 'utf8')) as Report;
    expect(report.run.status, `${outcome.stdout ?? ''}${outcome.stderr ?? ''}`).toBe('passed');
    const wrapping = report.run.results.filter((result) => result.source?.file === 'tests/wrapping.e2e.ts');
    const carriageReturns = report.run.results.filter((result) => result.source?.file === 'tests/carriage-returns.e2e.ts');
    expect(carriageReturns.map((result) => [result.titlePath.at(-1), `${result.source?.file}:${result.source?.line}`])).toEqual([
      ['cr f', 'tests/carriage-returns.e2e.ts:3'],
    ]);
    expect(wrapping.map((result) => [result.titlePath.at(-1), `${result.source?.file}:${result.source?.line}`])).toEqual([
      ['row a', 'tests/wrapping.e2e.ts:4'],
      ['row b', 'tests/wrapping.e2e.ts:4'],
      ['wrapped condition', 'tests/wrapping.e2e.ts:11'],
      ['own line c', 'tests/wrapping.e2e.ts:13'],
      ['kept first', 'tests/wrapping.e2e.ts:19'],
      ['kept second', 'tests/wrapping.e2e.ts:20'],
      ['through a getter', 'tests/wrapping.e2e.ts:22'],
      ['through a comma', 'tests/wrapping.e2e.ts:23'],
      ['from a support module', 'tests/wrapping.e2e.ts:25'],
      ['from a factory d', 'tests/wrapping.e2e.ts:28'],
      ['regex a\\)', 'tests/wrapping.e2e.ts:30'],
      ['optional e', 'tests/wrapping.e2e.ts:34'],
      ['through a helper', 'tests/wrapping.e2e.ts:41'],
      ['through a helper and bind', 'tests/wrapping.e2e.ts:44'],
      ['kept table g', 'tests/wrapping.e2e.ts:45'],
    ]);
  });

  it('selects every row of a wrapped table by the line its call opens on', async () => {
    const listed = await execFileAsync(process.execPath, [CLI, 'list', '--reporter', 'json', 'tests/wrapping.e2e.ts:4'], {
      cwd: project.dir,
      env,
    });
    const { pairs } = JSON.parse(listed.stdout) as { pairs: { title: string }[] };
    expect(pairs.map((pair) => pair.title)).toEqual(['row a', 'row b']);
  });
});
