import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collect, collectSetups, excludingEntry, relativeToRoot, selectPositionals } from '../../src/collect/collect.ts';
import { resolveConfig } from '../../src/config/resolve-run.ts';
import { stubEngine } from '../helpers/fake-engine.ts';

// What the config globs discovered, in discovery order. `tests/agent/notes.md`
// exists on disk but is not in this list: positionals only narrow it.
const DISCOVERED = [
  'tests/a.e2e.ts',
  'tests/agent/b.e2e.ts',
  'tests/agent/nested/c.e2e.ts',
  'tests/lit{x}.e2e.ts',
  'tests/other/d.e2e.ts',
];

let root: string;
// Windows and default macOS volumes resolve `tests/Agent` to `tests/agent`;
// Linux does not. The casing tests assert the behavior the host actually has.
let caseInsensitiveFs = false;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'e2e-collect-'));
  for (const file of [...DISCOVERED, 'tests/agent/notes.md']) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), '');
  }
  caseInsensitiveFs = existsSync(path.join(root, 'tests', 'Agent'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('selectPositionals', () => {
  it('keeps every discovered file when there are no positionals', () => {
    expect(selectPositionals(root, DISCOVERED, [])).toEqual({ files: DISCOVERED, unmatched: [], lines: new Map() });
  });

  it('matches a file path exactly, relative or absolute', () => {
    expect(selectPositionals(root, DISCOVERED, ['tests/a.e2e.ts']).files).toEqual(['tests/a.e2e.ts']);
    expect(selectPositionals(root, DISCOVERED, ['./tests/a.e2e.ts']).files).toEqual(['tests/a.e2e.ts']);
    expect(selectPositionals(root, DISCOVERED, [path.join(root, 'tests', 'a.e2e.ts')]).files).toEqual([
      'tests/a.e2e.ts',
    ]);
  });

  it('matches every discovered file beneath a directory', () => {
    const expected = ['tests/agent/b.e2e.ts', 'tests/agent/nested/c.e2e.ts'];
    expect(selectPositionals(root, DISCOVERED, ['tests/agent']).files).toEqual(expected);
    expect(selectPositionals(root, DISCOVERED, ['tests/agent/']).files).toEqual(expected);
    expect(selectPositionals(root, DISCOVERED, ['./tests/agent']).files).toEqual(expected);
    expect(selectPositionals(root, DISCOVERED, ['.']).files).toEqual(DISCOVERED);
  });

  it('never selects a file the config globs did not discover', () => {
    const selection = selectPositionals(root, DISCOVERED, ['tests/agent', 'tests/agent/notes.md', 'notes.md', 'notes']);
    expect(selection.files).toEqual(['tests/agent/b.e2e.ts', 'tests/agent/nested/c.e2e.ts']);
    expect(selection.unmatched).toEqual(['tests/agent/notes.md', 'notes.md', 'notes']);
  });

  it('matches a bare file name anywhere beneath the root', () => {
    expect(selectPositionals(root, DISCOVERED, ['a.e2e.ts']).files).toEqual(['tests/a.e2e.ts']);
    expect(selectPositionals(root, DISCOVERED, ['c.e2e.ts']).files).toEqual(['tests/agent/nested/c.e2e.ts']);
  });

  it('matches a file name with every extension dropped', () => {
    expect(selectPositionals(root, DISCOVERED, ['b']).files).toEqual(['tests/agent/b.e2e.ts']);
    expect(selectPositionals(root, DISCOVERED, ['d']).files).toEqual(['tests/other/d.e2e.ts']);
    // With a dot the positional is a file name, so its extensions have to be spelled out.
    expect(selectPositionals(root, DISCOVERED, ['b.e2e']).unmatched).toEqual(['b.e2e']);
  });

  it('matches a trailing run of path segments', () => {
    expect(selectPositionals(root, DISCOVERED, ['agent/b.e2e.ts']).files).toEqual(['tests/agent/b.e2e.ts']);
    expect(selectPositionals(root, DISCOVERED, ['nested/c.e2e.ts']).files).toEqual(['tests/agent/nested/c.e2e.ts']);
    expect(selectPositionals(root, DISCOVERED, ['./agent/b.e2e.ts']).files).toEqual(['tests/agent/b.e2e.ts']);
  });

  it('never matches a name inside a path segment', () => {
    const selection = selectPositionals(root, DISCOVERED, ['ests/a.e2e.ts', 'e2e.ts', '.e2e.ts', 'gent/b.e2e.ts']);
    expect(selection.files).toEqual([]);
    expect(selection.unmatched).toEqual(['ests/a.e2e.ts', 'e2e.ts', '.e2e.ts', 'gent/b.e2e.ts']);
  });

  it('splits a trailing :line off any positional form and keeps the lines per file', () => {
    const selection = selectPositionals(root, DISCOVERED, ['tests/a.e2e.ts:12', 'b:7', 'agent/b.e2e.ts:9', 'tests/other/*.e2e.ts:3']);
    expect(selection.files).toEqual(['tests/a.e2e.ts', 'tests/agent/b.e2e.ts', 'tests/other/d.e2e.ts']);
    expect(selection.unmatched).toEqual([]);
    expect([...selection.lines]).toEqual([
      ['tests/a.e2e.ts', [12]],
      ['tests/agent/b.e2e.ts', [7, 9]],
      ['tests/other/d.e2e.ts', [3]],
    ]);
  });

  it('selects a file whole when any positional names it without a line', () => {
    const selection = selectPositionals(root, DISCOVERED, ['tests/a.e2e.ts:12', 'tests/a.e2e.ts', 'd.e2e.ts:4']);
    expect(selection.files).toEqual(['tests/a.e2e.ts', 'tests/other/d.e2e.ts']);
    expect([...selection.lines]).toEqual([['tests/other/d.e2e.ts', [4]]]);
  });

  it('reads :0 and a path that exists on disk as the path itself', () => {
    expect(selectPositionals(root, DISCOVERED, ['tests/a.e2e.ts:0']).unmatched).toEqual(['tests/a.e2e.ts:0']);
    writeFileSync(path.join(root, 'tests', 'a.e2e.ts:1'), '');
    try {
      const literal = selectPositionals(root, [...DISCOVERED, 'tests/a.e2e.ts:1'], ['tests/a.e2e.ts:1']);
      expect(literal.files).toEqual(['tests/a.e2e.ts:1']);
      expect(literal.lines.size).toBe(0);
    } finally {
      rmSync(path.join(root, 'tests', 'a.e2e.ts:1'));
    }
  });

  it('keeps names and globs case-sensitive on every filesystem', () => {
    const selection = selectPositionals(root, DISCOVERED, ['A.e2e.ts', 'B', 'Agent/b.e2e.ts', 'tests/Agent/*.e2e.ts']);
    expect(selection.files).toEqual([]);
    expect(selection.unmatched).toEqual(['A.e2e.ts', 'B', 'Agent/b.e2e.ts', 'tests/Agent/*.e2e.ts']);
  });

  it('matches a glob against the discovered files with the config grammar', () => {
    expect(selectPositionals(root, DISCOVERED, ['tests/*.e2e.ts']).files).toEqual(['tests/a.e2e.ts', 'tests/lit{x}.e2e.ts']);
    expect(selectPositionals(root, DISCOVERED, ['tests/**/c.e2e.ts']).files).toEqual([
      'tests/agent/nested/c.e2e.ts',
    ]);
    expect(selectPositionals(root, DISCOVERED, ['tests/?.e2e.ts']).files).toEqual(['tests/a.e2e.ts']);
    expect(selectPositionals(root, DISCOVERED, ['**/*.e2e.ts']).files).toEqual(DISCOVERED);
  });

  it('unions directories, globs, and names and preserves discovery order', () => {
    const selection = selectPositionals(root, DISCOVERED, ['tests/other', 'tests/agent/*.e2e.ts', 'a']);
    expect(selection.files).toEqual(['tests/a.e2e.ts', 'tests/agent/b.e2e.ts', 'tests/other/d.e2e.ts']);
    expect(selection.unmatched).toEqual([]);
  });

  it('reports each positional that selected nothing, as written', () => {
    const selection = selectPositionals(root, DISCOVERED, ['tests/agnet', 'tests/*.spec.ts', 'tests/a.e2e.ts']);
    expect(selection.files).toEqual(['tests/a.e2e.ts']);
    expect(selection.unmatched).toEqual(['tests/agnet', 'tests/*.spec.ts']);
  });

  it('rejects a positional outside the project root', () => {
    expect(() => selectPositionals(root, DISCOVERED, ['../elsewhere.e2e.ts'])).toThrow(/outside the project root/);
    expect(() => selectPositionals(root, DISCOVERED, ['tests/../../x.e2e.ts'])).toThrow(/outside the project root/);
  });

  it('rejects a malformed glob with INVALID_GLOB', () => {
    expect(() => selectPositionals(root, DISCOVERED, ['tests/**agent/*.ts'])).toThrow(/complete path segment/);
    expect(() => selectPositionals(root, DISCOVERED, ['tests/{a,b}.e2e.ts'])).toThrow(/brace expansion/);
    expect(() => selectPositionals(root, DISCOVERED, ['tests/*.e2e.[jt]s'])).toThrow(/character classes/);
  });

  it('selects an existing file by its path whatever its name is spelled with', () => {
    expect(selectPositionals(root, DISCOVERED, ['tests/lit{x}.e2e.ts']).files).toEqual(['tests/lit{x}.e2e.ts']);
    // The same spelling for a file that does not exist is read as a glob, and told why it cannot be one.
    expect(() => selectPositionals(root, DISCOVERED, ['tests/lit{y}.e2e.ts'])).toThrow(/brace expansion/);
  });

  it('follows on-disk casing for existing files and directories on a case-insensitive filesystem', (ctx) => {
    if (!caseInsensitiveFs) ctx.skip();
    expect(selectPositionals(root, DISCOVERED, ['tests/Agent']).files).toEqual([
      'tests/agent/b.e2e.ts',
      'tests/agent/nested/c.e2e.ts',
    ]);
    expect(selectPositionals(root, DISCOVERED, ['TESTS/A.e2e.ts']).files).toEqual(['tests/a.e2e.ts']);
  });

  it('treats a differently cased path as unmatched on a case-sensitive filesystem', (ctx) => {
    if (caseInsensitiveFs) ctx.skip();
    const selection = selectPositionals(root, DISCOVERED, ['tests/Agent', 'TESTS/A.e2e.ts']);
    expect(selection.files).toEqual([]);
    expect(selection.unmatched).toEqual(['tests/Agent', 'TESTS/A.e2e.ts']);
  });
});

describe('collect', () => {
  it('names look-alike files under the directory a ./-prefixed glob starts in', async () => {
    const projectRoot = mkdtempSync(path.join(tmpdir(), 'e2e-near-miss-'));
    try {
      mkdirSync(path.join(projectRoot, 'tests'));
      writeFileSync(path.join(projectRoot, 'tests', 'login.test.ts'), '');
      const config = resolveConfig(
        { targets: [{ name: 'web', engine: stubEngine('web') }], tests: './tests/**/*.e2e.ts' },
        { projectRoot, env: {} as NodeJS.ProcessEnv },
      );
      const collection = await collect(config);
      expect(collection.files).toEqual([]);
      expect(collection.nearMisses).toEqual(['tests/login.test.ts']);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('collects no file that a "!" exclusion names, and never offers one as a look-alike', async () => {
    const projectRoot = mkdtempSync(path.join(tmpdir(), 'e2e-exclude-'));
    try {
      for (const file of ['tests/wip/b.e2e.ts', 'tests/wip/c.test.ts', 'tests/login.test.ts']) {
        mkdirSync(path.dirname(path.join(projectRoot, file)), { recursive: true });
        writeFileSync(path.join(projectRoot, file), '');
      }
      const resolve = (): ReturnType<typeof resolveConfig> =>
        resolveConfig(
          { targets: [{ name: 'web', engine: stubEngine('web') }], tests: ['tests/**/*.e2e.ts', '!tests/wip/**'] },
          { projectRoot, env: {} as NodeJS.ProcessEnv },
        );
      const empty = await collect(resolve());
      expect(empty.files).toEqual([]);
      expect(empty.nearMisses).toEqual(['tests/login.test.ts']);
      writeFileSync(path.join(projectRoot, 'tests', 'a.e2e.ts'), '');
      expect((await collect(resolve())).files.map((file) => file.file)).toEqual(['tests/a.e2e.ts']);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('narrows collection to a literal prefix, or tolerates a failing file on request', async () => {
    const projectRoot = mkdtempSync(path.join(tmpdir(), 'e2e-prefix-'));
    try {
      for (const [file, source] of Object.entries({
        'tests/healthy/a.e2e.ts': 'export {};\n',
        'tests/broken/b.e2e.ts': 'const broken = ;\n',
      })) {
        mkdirSync(path.dirname(path.join(projectRoot, file)), { recursive: true });
        writeFileSync(path.join(projectRoot, file), source);
      }
      const config = resolveConfig(
        { targets: [{ name: 'web', engine: stubEngine('web') }], tests: 'tests/**/*.e2e.ts' },
        { projectRoot, env: {} as NodeJS.ProcessEnv },
      );
      await expect(collect(config)).rejects.toThrow(/failed to collect tests\/broken\/b\.e2e\.ts/);
      const narrowed = await collect(config, [], undefined, 'tests/healthy');
      expect(narrowed.files.map((file) => file.file)).toEqual(['tests/healthy/a.e2e.ts']);
      expect(narrowed.uncollected).toEqual([]);
      const absolute = await collect(config, [], undefined, path.join(projectRoot, 'tests', 'healthy'));
      expect(absolute.files.map((file) => file.file)).toEqual(['tests/healthy/a.e2e.ts']);
      expect(absolute.uncollected).toEqual([]);
      await expect(collect(config, [], undefined, 'tests/broken')).rejects.toThrow(/failed to collect tests\/broken\/b\.e2e\.ts/);
      await expect(collect(config, [], undefined, '')).rejects.toThrow(/failed to collect tests\/broken\/b\.e2e\.ts/);
      // A listing keeps what it could read, so a caller that reports the rest still gets the list.
      const tolerated = await collect(config, [], undefined, undefined, true);
      expect(tolerated.files.map((file) => file.file)).toEqual(['tests/healthy/a.e2e.ts']);
      expect(tolerated.uncollected.map((file) => file.file)).toEqual(['tests/broken/b.e2e.ts']);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('imports only the named files by default, and every discovered file when asked to', async () => {
    const projectRoot = mkdtempSync(path.join(tmpdir(), 'e2e-imports-'));
    try {
      mkdirSync(path.join(projectRoot, 'tests', 'healthy'), { recursive: true });
      mkdirSync(path.join(projectRoot, 'tests', 'broken'), { recursive: true });
      writeFileSync(path.join(projectRoot, 'tests', 'healthy', 'a.e2e.ts'), 'export {};\n');
      writeFileSync(path.join(projectRoot, 'tests', 'broken', 'b.e2e.ts'), 'const broken = ;\n');
      const config = resolveConfig(
        { targets: [{ name: 'web', engine: stubEngine('web') }], tests: 'tests/**/*.e2e.ts' },
        { projectRoot, env: {} as NodeJS.ProcessEnv },
      );

      const named = await collect(config, ['tests/healthy/a.e2e.ts']);
      expect(named.files.map((file) => file.file)).toEqual(['tests/healthy/a.e2e.ts']);
      // The broken file outside the names is never imported.
      expect(named.uncollected).toEqual([]);
      const all = await collect(config, ['tests/healthy/a.e2e.ts'], undefined, undefined, true, false);
      expect(all.uncollected.map((file) => file.file)).toEqual(['tests/broken/b.e2e.ts']);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('imports only the setup file a selected test consumes', async () => {
    const projectRoot = mkdtempSync(path.join(tmpdir(), 'e2e-setup-on-demand-'));
    try {
      mkdirSync(path.join(projectRoot, 'tests'), { recursive: true });
      for (const [file, source] of Object.entries({
        'tests/auth.setup.e2e.ts': "import { test } from 'e2e';\ntest.setup('sign in', { sessions: ['member'] }, async () => {});\n",
        'tests/other.setup.e2e.ts': "import { test } from 'e2e';\ntest.setup('other', { sessions: ['other'] }, async () => {});\n",
        'tests/consumer.e2e.ts': "import { test } from 'e2e';\ntest('needs member', { session: 'member' }, async () => {});\n",
        'tests/broken.e2e.ts': 'const broken = ;\n',
      })) {
        writeFileSync(path.join(projectRoot, file), source);
      }
      const config = resolveConfig(
        { targets: [{ name: 'web', engine: stubEngine('web') }], tests: 'tests/**/*.e2e.ts' },
        { projectRoot, env: {} as NodeJS.ProcessEnv },
      );

      const collection = await collect(config, ['tests/consumer.e2e.ts']);
      // 只导入选中的测试与它消费的 setup 文件，无关 setup 和坏文件都不加载
      expect(collection.files.map((file) => file.file)).toEqual(['tests/auth.setup.e2e.ts', 'tests/consumer.e2e.ts']);
      expect(collection.uncollected).toEqual([]);
      expect(collection.files.find((file) => file.file === 'tests/auth.setup.e2e.ts')?.selected).toBe(false);
      expect(collection.tests.filter((test) => test.kind === 'setup').map((test) => test.sessions)).toEqual([['member']]);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('finds a setup file whose session name is computed at runtime', async () => {
    const projectRoot = mkdtempSync(path.join(tmpdir(), 'e2e-setup-dynamic-'));
    try {
      mkdirSync(path.join(projectRoot, 'tests'), { recursive: true });
      writeFileSync(
        path.join(projectRoot, 'tests', 'dynamic.setup.e2e.ts'),
        "import { test } from 'e2e';\nconst name = ['mem', 'ber'].join('');\ntest.setup('dynamic', { sessions: [name] }, async () => {});\n",
      );
      writeFileSync(
        path.join(projectRoot, 'tests', 'consumer.e2e.ts'),
        "import { test } from 'e2e';\ntest('needs member', { session: 'member' }, async () => {});\n",
      );
      const config = resolveConfig(
        { targets: [{ name: 'web', engine: stubEngine('web') }], tests: 'tests/**/*.e2e.ts' },
        { projectRoot, env: {} as NodeJS.ProcessEnv },
      );

      const collection = await collect(config, ['tests/consumer.e2e.ts']);
      expect(collection.files.map((file) => file.file)).toEqual(['tests/consumer.e2e.ts', 'tests/dynamic.setup.e2e.ts']);
      expect(collection.tests.filter((test) => test.kind === 'setup').map((test) => test.sessions)).toEqual([['member']]);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('collects only the setup files needed for the sessions of an in-memory test', async () => {
    const projectRoot = mkdtempSync(path.join(tmpdir(), 'e2e-setup-collection-'));
    try {
      mkdirSync(path.join(projectRoot, 'tests'), { recursive: true });
      for (const [file, source] of Object.entries({
        'tests/auth.setup.e2e.ts': "import { test } from 'e2e';\ntest.setup('sign in', { sessions: ['member'] }, async () => {});\n",
        'tests/other.setup.e2e.ts': "import { test } from 'e2e';\ntest.setup('other', { sessions: ['other'] }, async () => {});\n",
        'tests/ordinary.e2e.ts': "import { test } from 'e2e';\ntest('ordinary', async () => {});\n",
      })) {
        writeFileSync(path.join(projectRoot, file), source);
      }
      const config = resolveConfig(
        { targets: [{ name: 'web', engine: stubEngine('web') }], tests: 'tests/**/*.e2e.ts' },
        { projectRoot, env: {} as NodeJS.ProcessEnv },
      );

      expect((await collectSetups(config, [])).files).toEqual([]);
      const collection = await collectSetups(config, ['member']);
      expect(collection.files.map((file) => file.file)).toEqual(['tests/auth.setup.e2e.ts']);
      expect(collection.uncollected).toEqual([]);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('caps a kept collection failure reason at 8 KiB on a code point boundary', async () => {
    const projectRoot = mkdtempSync(path.join(tmpdir(), 'e2e-uncollected-'));
    try {
      mkdirSync(path.join(projectRoot, 'tests'), { recursive: true });
      writeFileSync(path.join(projectRoot, 'tests', 'ascii.e2e.ts'), `throw new Error('E'.repeat(20000));\n`);
      writeFileSync(path.join(projectRoot, 'tests', 'cjk.e2e.ts'), `throw new Error('错'.repeat(6000));\n`);
      const config = resolveConfig(
        { targets: [{ name: 'web', engine: stubEngine('web') }], tests: 'tests/**/*.e2e.ts' },
        { projectRoot, env: {} as NodeJS.ProcessEnv },
      );

      const kept = await collect(config, [], undefined, undefined, true);
      const reasons = new Map(kept.uncollected.map((file) => [file.file, file.reason]));
      const ascii = reasons.get('tests/ascii.e2e.ts') ?? '';
      const cjk = reasons.get('tests/cjk.e2e.ts') ?? '';
      expect(ascii.startsWith('EEE')).toBe(true);
      expect(Buffer.byteLength(ascii, 'utf8')).toBeLessThanOrEqual(8192);
      // A multi-byte message is cut between characters, never through one.
      expect(cjk.startsWith('错')).toBe(true);
      expect(cjk).not.toContain('�');
      expect(Buffer.byteLength(cjk, 'utf8')).toBeLessThanOrEqual(8192);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});

describe('relativeToRoot', () => {
  // Simulated with path.win32 so the drive and UNC rules run on every host.
  it('normalizes Windows paths inside the root with / separators', () => {
    const win = path.win32;
    expect(relativeToRoot('C:\\proj', 'C:\\proj\\tests\\a.e2e.ts', win)).toBe('tests/a.e2e.ts');
    expect(relativeToRoot('C:\\proj', 'c:\\proj\\tests\\agent\\', win)).toBe('tests/agent');
    expect(relativeToRoot('C:\\proj', 'tests\\agent', win)).toBe('tests/agent');
    expect(relativeToRoot('C:\\proj', 'C:\\proj', win)).toBe('.');
  });

  it('rejects Windows paths on another drive or UNC share as outside the root', () => {
    const win = path.win32;
    expect(() => relativeToRoot('C:\\proj', 'D:\\proj\\tests\\a.e2e.ts', win)).toThrow(/outside the project root/);
    expect(() => relativeToRoot('C:\\proj', '\\\\server\\share\\tests\\a.e2e.ts', win)).toThrow(
      /outside the project root/,
    );
    expect(() => relativeToRoot('\\\\server\\share\\proj', 'C:\\proj\\tests\\a.e2e.ts', win)).toThrow(
      /outside the project root/,
    );
    expect(() => relativeToRoot('C:\\proj', 'C:\\other\\a.e2e.ts', win)).toThrow(/outside the project root/);
  });
});

describe('excludingEntry', () => {
  const tests = ['tests/**/*.e2e.ts', '!tests/agent/**'];

  it('names the ! entry that takes out the file a positional names', () => {
    expect(excludingEntry(root, tests, 'tests/agent/b.e2e.ts')).toBe('!tests/agent/**');
    expect(excludingEntry(root, tests, 'tests/agent/b.e2e.ts:3')).toBe('!tests/agent/**');
    expect(excludingEntry(root, tests, 'tests/a.e2e.ts')).toBeUndefined();
    expect(excludingEntry(root, tests, 'tests/agent/*.e2e.ts')).toBeUndefined();
    expect(excludingEntry(root, tests, 'tests/agent/notes.md')).toBeUndefined();
  });

  it('finds the excluded file a bare name or a path suffix names', () => {
    expect(excludingEntry(root, tests, 'b.e2e.ts')).toBe('!tests/agent/**');
    expect(excludingEntry(root, tests, 'nested/c.e2e.ts')).toBe('!tests/agent/**');
    expect(excludingEntry(root, tests, 'b')).toBe('!tests/agent/**');
    expect(excludingEntry(root, tests, 'd.e2e.ts')).toBeUndefined();
    expect(excludingEntry(root, tests, 'missing.e2e.ts')).toBeUndefined();
  });

  it('compares an existing file in its on-disk casing on a case-insensitive filesystem', (ctx) => {
    if (!caseInsensitiveFs) ctx.skip();
    expect(excludingEntry(root, tests, 'Tests/Agent/b.e2e.ts')).toBe('!tests/agent/**');
  });
});
