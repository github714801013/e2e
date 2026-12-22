/**
 * 按需 setup 扫描与测试消费 session 的单元测试。
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanSetupFiles } from '../../src/collect/setup-scan.ts';
import { collectModule, consumedSessionsOfRegistration, consumedSessionsOfTest, test } from '../../src/collect/registry.ts';

const noop = async () => {};

describe('scanSetupFiles', () => {
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'e2e-setup-scan-'));
    for (const [file, content] of Object.entries({
      'tests/setup-single.e2e.ts': "test.setup('a', { session: 'single' }, async () => {});\n",
      'tests/setup-double.e2e.ts': "test.setup('b', { session: \"double\" }, async () => {});\n",
      'tests/setup-backtick.e2e.ts': 'test.setup(`c`, { session: `backtick` }, async () => {});\n',
      'tests/setup-dynamic.e2e.ts': "const name = String(Date.now());\ntest.setup('d', { session: name }, async () => {});\n",
      'tests/setup-other.e2e.ts': "test.setup('e', { session: 'other' }, async () => {});\n",
      'tests/ordinary.e2e.ts': "test('o', async () => {});\n",
    })) {
      const absolute = path.join(root, file);
      mkdirSync(path.dirname(absolute), { recursive: true });
      writeFileSync(absolute, content);
    }
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('returns empty lists for empty input', async () => {
    expect(await scanSetupFiles(root, [], ['single'])).toEqual({ setupFiles: [], named: [] });
    expect(await scanSetupFiles(root, ['tests/setup-single.e2e.ts'], [])).toEqual({ setupFiles: [], named: [] });
  });

  it('matches sessions with each quote style and keeps input order', async () => {
    const files = [
      'tests/missing.e2e.ts',
      'tests/ordinary.e2e.ts',
      'tests/setup-other.e2e.ts',
      'tests/setup-backtick.e2e.ts',
      'tests/setup-double.e2e.ts',
      'tests/setup-single.e2e.ts',
      'tests/setup-dynamic.e2e.ts',
    ];
    expect(await scanSetupFiles(root, files, ['single', 'double', 'backtick'])).toEqual({
      setupFiles: [
        'tests/setup-other.e2e.ts',
        'tests/setup-backtick.e2e.ts',
        'tests/setup-double.e2e.ts',
        'tests/setup-single.e2e.ts',
        'tests/setup-dynamic.e2e.ts',
      ],
      named: ['tests/setup-backtick.e2e.ts', 'tests/setup-double.e2e.ts', 'tests/setup-single.e2e.ts'],
    });
  });

  it('lists a setup file with a dynamic session name only among setupFiles', async () => {
    const scan = await scanSetupFiles(root, ['tests/setup-dynamic.e2e.ts'], ['anything']);
    expect(scan).toEqual({
      setupFiles: ['tests/setup-dynamic.e2e.ts'],
      named: [],
    });
  });
});

describe('consumedSessionsOfTest', () => {
  it('uses the nearest group or test declaration for session and sessions, deduplicated', async () => {
    const registration = await collectModule(async () => {
      test.describe('outer', { session: 'outer', sessions: ['ignored'] }, () => {
        test.describe('inner', { sessions: ['inner', 'shared'] }, () => {
          test('inherits group sessions', noop);
          test('uses its own session', { session: 'own' }, noop);
          test('merges session and sessions', { session: 'own', sessions: ['other', 'own'] }, noop);
        });
      });
      test('plain', noop);
    });
    const consumed = registration.tests.map((entry) => consumedSessionsOfTest(entry));
    expect(consumed).toEqual([
      ['outer', 'inner', 'shared'],
      ['own', 'inner', 'shared'],
      ['own', 'other'],
      [],
    ]);
    expect(consumedSessionsOfRegistration(registration)).toEqual(['outer', 'inner', 'shared', 'own', 'other']);
  });
});
