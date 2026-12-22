/** Collection realm: imports test modules and derives stable identities. */

import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { compileGlob, compileGlobList, discoverFiles, GLOB_SYNTAX, literalPrefix, matchesGlob } from '@e2e-dev/core/lib/internal/globs';
import { CollectionError, ConfigurationError, isE2EError, truncateUtf8 } from '@e2e-dev/core/lib/internal/errors';
import { isVersionSkewError } from '@e2e-dev/core/lib/internal/realm-slot';
import { setupTestId, testId } from '@e2e-dev/core/lib/internal/ids';
import { explainModuleError } from '../config/diagnose.ts';
import { collectFile } from './collect-file.ts';
import { realPath } from './real-path.ts';
import type { ResolvedConfig } from '@e2e-dev/core/lib/config/resolve';
import { staticSecretLedger } from '@e2e-dev/core/lib/run/secrecy';
import { declarationSite } from './fixture-errors.ts';
import {
  consumedSessionsOfTest,
  groupChain,
  groupTitles,
  outermostSerialGroup,
  type GroupNode,
  type ModuleRegistration,
  type RegisteredTest,
} from './registry.ts';
import { scanSetupFiles } from './setup-scan.ts';
import { parallelPlacements, type ParallelPlacement } from './parallel.ts';
import type { SourceLocation } from '@e2e-dev/core/lib/internal/source';
import type { TestIdentity } from '@e2e-dev/core/lib/run/records';

/** A reason enters `e2e list --reporter json`, so one huge module error cannot bloat every listing. */
const MAX_UNCOLLECTED_REASON_BYTES = 8192;

export interface CollectedTest extends RegisteredTest, TestIdentity {
  /** Outermost serial group, when the test is a serial-group member. */
  readonly serialRoot: GroupNode | undefined;
  /** Where the test sits among its file's parallel scopes; the planner reads it and no record carries it. */
  readonly parallel: ParallelPlacement;
  /**
   * Whether the positionals selected this test (always, with none): its
   * file, and its declaration line when the file was named as `file:line`.
   * An unselected ordinary test is reported as unselected; an unselected
   * setup test still runs when a selected test consumes its session, which
   * is why the file was collected at all.
   */
  readonly selected: boolean;
  /** Whether `.only` focuses this test (`focusedTests`); a focused test in the run filters every unfocused one. */
  readonly focused: boolean;
}

/** Narrows a collected test to its reportable, serializable identity. */
export function testIdentity(test: CollectedTest): TestIdentity {
  return {
    kind: test.kind,
    title: test.title,
    titlePath: test.titlePath,
    declarationIndex: test.declarationIndex,
    sessions: test.sessions,
    tags: test.tags,
    source: test.source,
    file: test.file,
    id: test.id,
    serialId: test.serialId,
  };
}

export interface CollectedFile {
  readonly file: string;
  readonly absolutePath: string;
  readonly registration: ModuleRegistration;
  readonly tests: readonly CollectedTest[];
  /** Whether the positionals selected this file; a test in it is selected too unless `lines` leaves it out. */
  readonly selected: boolean;
  /**
   * The declaration lines `file:line` positionals named, when every
   * positional that selected the file named one: only the tests declared at
   * those lines are selected. Absent when the file was selected whole.
   */
  readonly lines?: readonly number[];
  /**
   * With `lines`, the lines at which this file itself declares tests, for the
   * `NO_TESTS` message. A test the file registers from a module it imports
   * is declared there, not here, and no line of this file names it.
   */
  readonly declaredLines?: readonly number[];
}

export interface Collection {
  /**
   * Every file the collection imported: files selected by positionals or a
   * prefix, plus setup files that produce sessions those tests consume.
   * Positionals mark files `selected`; a needed setup file stays unselected
   * so only its setup tests run, which makes `e2e run login.e2e.ts` work
   * without also naming `auth.setup.e2e.ts`.
   */
  readonly files: readonly CollectedFile[];
  readonly tests: readonly CollectedTest[];
  /**
   * Files that look like tests but match no config glob, gathered only when
   * the globs matched nothing: a `login.test.ts` beside an empty `tests/**`
   * is almost always the file the author meant.
   */
  readonly nearMisses: readonly string[];
  /**
   * Positional arguments, as written, that selected no discovered file. They
   * are not an error on their own: a positional narrows the selection, and
   * the `NO_TESTS` message names them when nothing is left to run.
   */
  readonly unmatchedPositionals: readonly string[];
  /**
   * Files the collection tried to import but could not collect. A narrowed
   * run keeps going past one; a selected test whose session has no setup test
   * gets these files named in its error, since the setup may be in one.
   */
  readonly uncollected: readonly UncollectedFile[];
}

/** A discovered file a narrowed run could not collect, and why. */
export interface UncollectedFile {
  readonly file: string;
  readonly reason: string;
}

/** Suffixes other runners use, and ours with the wrong extension. */
const NEAR_MISS_SUFFIXES = [
  '*.test.ts',
  '*.spec.ts',
  '*.test.js',
  '*.spec.js',
  '*.e2e.js',
  '*.e2e.mjs',
  '*.e2e.mts',
  '*.e2e.cts',
  '*.e2e.tsx',
  '*.e2e-spec.ts',
  '*.e2e.test.ts',
  '*.e2e.spec.ts',
];

/**
 * Test-looking files under the directories the config globs name that no
 * glob matches. The scan stays inside each including glob's literal prefix
 * (`tests/` for `tests/**\/*.e2e.ts`), so a repository's unit tests elsewhere
 * are not offered as candidates, and a file a `!` exclusion names is left out
 * on purpose, so it is never offered either.
 */
function findNearMissTestFiles(projectRoot: string, patterns: readonly string[]): string[] {
  const { include, exclude } = compileGlobList(patterns);
  const prefixes = new Set(
    include.map((glob) => {
      const literal = literalPrefix(glob);
      // A glob with no wildcard names one file; look beside it.
      if (literal.length === glob.segments.length) literal.pop();
      return literal.join('/');
    }),
  );
  const candidates = [...prefixes].flatMap((prefix) =>
    NEAR_MISS_SUFFIXES.map((suffix) => (prefix === '' ? `**/${suffix}` : `${prefix}/**/${suffix}`)),
  );
  return discoverFiles(projectRoot, candidates).filter(
    (file) => ![...include, ...exclude].some((glob) => matchesGlob(glob, file)),
  );
}

/** Derives the serial unit source ID. */
function serialSourceId(file: string, group: GroupNode): string {
  return `serial::${testId(file, groupTitles(group))}`;
}

/**
 * Whether a test's recorded declaration is in the collected module itself,
 * rather than in a module it imports. `captureSource` records the module's
 * own frame when there is one, so the paths agree except for symlinks.
 */
function declaredIn(absolutePath: string, source: SourceLocation | undefined): boolean {
  if (source === undefined) return false;
  return source.file === absolutePath || realPath(source.file) === realPath(absolutePath);
}

function toCollectedTests(
  file: string,
  absolutePath: string,
  registration: ModuleRegistration,
  selected: boolean,
  lines: readonly number[] | undefined,
): CollectedTest[] {
  const seenTitlePaths = new Set<string>();
  const placementOf = parallelPlacements(registration);
  const isSelected = registration.tests.map(
    (registered) =>
      selected &&
      (lines === undefined || (declaredIn(absolutePath, registered.source) && lines.includes(registered.source!.line))),
  );
  const focused = focusedTests(registration.tests, isSelected);
  return registration.tests.map((registered, index) => {
    const encoded = testId(file, registered.titlePath);
    if (seenTitlePaths.has(encoded)) {
      throw new CollectionError(
        `duplicate title path ${registered.titlePath.join(' > ')} in ${file}`,
      );
    }
    seenTitlePaths.add(encoded);
    const serialRoot = outermostSerialGroup(registered.group);
    return {
      ...registered,
      file,
      id: registered.kind === 'setup' ? setupTestId(file, registered.titlePath) : encoded,
      serialRoot,
      parallel: placementOf(groupChain(registered.group)),
      serialId: serialRoot === undefined ? undefined : serialSourceId(file, serialRoot),
      selected: isSelected[index]!,
      focused: focused[index]!,
    };
  });
}

/**
 * Which of a file's tests `.only` focuses, by Playwright's rule: a test
 * marked `only` is focused, and so is a test inside a focused group unless
 * something inside that group (its innermost focused one) is marked `only`
 * too, which narrows the focus to it. A skipped test stays focused, so it
 * reports its own skip and CI still rejects the `.only`. Like Playwright,
 * focus is decided after line selection: a test the lines left out neither
 * is focused nor narrows a group around it.
 */
function focusedTests(tests: readonly RegisteredTest[], isSelected: readonly boolean[]): boolean[] {
  const markers = tests.map((test, index) => isSelected[index] ? [
    ...groupChain(test.group).filter((group) => group.options.only === true),
    ...(test.options.only === true ? [test] : []),
  ] : []);
  // A focused group with a marker below it on some test's path keeps only that marker's tests.
  const narrowed = new Set(markers.flatMap((onPath) => onPath.slice(0, -1)));
  return tests.map((test, index) => {
    const innermost = markers[index]!.at(-1);
    return innermost === test || (innermost !== undefined && !narrowed.has(innermost));
  });
}

/**
 * Normalizes an absolute or relative path to the project-root-relative wire
 * form: `/` separators, no `./` prefix or trailing `/`. The project root
 * itself normalizes to `.`. `platformPath` is the host's `path` module; tests
 * pass `path.win32` to exercise drive and UNC semantics on any host.
 */
export function relativeToRoot(
  projectRoot: string,
  filePath: string,
  platformPath: typeof path = path,
): string {
  const relative = platformPath.isAbsolute(filePath)
    ? platformPath.relative(projectRoot, filePath)
    : filePath;
  // On Windows `path.relative` returns the target unchanged when it sits on
  // another drive or UNC share; a result that is still absolute is outside.
  if (platformPath.isAbsolute(relative)) {
    throw new CollectionError(`test file is outside the project root: ${filePath}`);
  }
  const normalized = path.posix.normalize(relative.split(platformPath.sep).join('/'));
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new CollectionError(`test file is outside the project root: ${filePath}`);
  }
  return normalized.length > 1 && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
}

/**
 * The root-relative path of an existing entry as the filesystem spells it.
 * Discovery reports directory-listing casing, so on a case-insensitive
 * filesystem (Windows, default macOS) a positional typed in another case
 * must be compared in on-disk casing or it silently matches nothing.
 * Returns undefined when the real path leaves the root (a symlink out of the
 * project), which discovery does not follow either.
 */
function onDiskRelativePath(projectRoot: string, absolutePath: string): string | undefined {
  try {
    const real = realpathSync.native(absolutePath);
    const realRoot = realpathSync.native(projectRoot);
    return relativeToRoot(realRoot, real);
  } catch {
    return undefined;
  }
}

/** Discovered files narrowed by positional arguments, plus the positionals that selected none. */
export interface PositionalSelection {
  readonly files: readonly string[];
  readonly unmatched: readonly string[];
  /**
   * For each selected file that only `file:line` positionals named, the
   * lines they named, in the order given. A file one positional named whole
   * is not here: its tests are all selected.
   */
  readonly lines: ReadonlyMap<string, readonly number[]>;
}

/** `path:line`, the line a positive integer; the path is any positional form. */
const LINE_SUFFIX = /^(.+):([1-9]\d*)$/u;

/**
 * Splits a `file:line` positional. A positional that exists on disk as
 * written is a path even when it ends like one, so a file named `a:1` is
 * still selectable by name.
 */
function splitLine(projectRoot: string, positional: string): { readonly path: string; readonly line: number | undefined } {
  const match = LINE_SUFFIX.exec(positional);
  if (match === null || statSync(path.resolve(projectRoot, positional), { throwIfNoEntry: false }) !== undefined) {
    return { path: positional, line: undefined };
  }
  return { path: match[1]!, line: Number(match[2]) };
}

/**
 * Narrows the files the config globs discovered by positional arguments. Each
 * positional resolves from the project root and is one of: an existing
 * directory selecting every discovered file beneath it, an existing file
 * matched exactly (whatever its name is spelled with), a glob (any wildcard
 * of the test glob grammar, or a form it rejects with a hint) matched against
 * the discovered files, or a name: a positional that exists nowhere selects
 * the discovered files whose root-relative path equals it or ends with it at a
 * segment boundary (`saved-tests.e2e.ts`, `regression/saved-tests.e2e.ts`),
 * and one with no `/` and no `.` selects the files whose base name up to the
 * first `.` equals it (`saved-tests`). Names are exact and case-sensitive,
 * like globs. Any form may end in `:line` (`tests/signup.e2e.ts:12`) to
 * select only the test declared at that line of each file it names.
 * Positionals only narrow: a file the config globs did not discover is never
 * selected. Discovery order is preserved.
 */
export function selectPositionals(
  projectRoot: string,
  discovered: readonly string[],
  positionals: readonly string[],
): PositionalSelection {
  if (positionals.length === 0) return { files: discovered, unmatched: [], lines: new Map() };
  const selected = new Set<string>();
  const whole = new Set<string>();
  const lines = new Map<string, number[]>();
  const unmatched: string[] = [];
  for (const positional of positionals) {
    const { path: named, line } = splitLine(projectRoot, positional);
    const matches = positionalMatcher(projectRoot, named);
    let matchedAny = false;
    for (const file of discovered) {
      if (!matches(file)) continue;
      selected.add(file);
      matchedAny = true;
      if (line === undefined) whole.add(file);
      else lines.set(file, [...(lines.get(file) ?? []), line]);
    }
    if (!matchedAny) unmatched.push(positional);
  }
  for (const file of whole) lines.delete(file);
  return { files: discovered.filter((file) => selected.has(file)), unmatched, lines };
}

/**
 * The `!` entry of `tests` that takes out a file the positional names: an
 * including glob matches the file and this exclusion does too. An existing
 * path is the file, in its on-disk casing as `positionalMatcher` compares
 * it; any other name is the path as written or a file it names the way
 * `nameMatcher` matches it, among those the including globs find with the
 * exclusions left out, a walk only a `NO_TESTS` message pays for. Undefined for a glob and for a
 * positional no exclusion explains, so the message says why the file is not
 * selected instead of offering a look-alike.
 */
export function excludingEntry(projectRoot: string, tests: readonly string[], positional: string): string | undefined {
  const typed = relativeToRoot(projectRoot, splitLine(projectRoot, positional).path);
  if (GLOB_SYNTAX.test(typed)) return undefined;
  const absolutePath = path.resolve(projectRoot, typed);
  const including = tests.filter((entry) => !entry.startsWith('!'));
  const excluding = tests.filter((entry) => entry.startsWith('!'));
  const { include } = compileGlobList(including);
  const named =
    statSync(absolutePath, { throwIfNoEntry: false }) === undefined
      ? [typed, ...discoverFiles(projectRoot, including).filter(nameMatcher(typed))]
      : [onDiskRelativePath(projectRoot, absolutePath) ?? typed];
  for (const file of named.filter((candidate) => include.some((glob) => matchesGlob(glob, candidate)))) {
    const entry = excluding.find((exclusion) => matchesGlob(compileGlob(exclusion.slice(1)), file));
    if (entry !== undefined) return entry;
  }
  return undefined;
}

function positionalMatcher(projectRoot: string, positional: string): (file: string) => boolean {
  const normalized = relativeToRoot(projectRoot, positional);
  if (normalized === '.') return () => true;
  // An existing entry is a path, whatever its name is spelled with, and
  // follows the filesystem's own case rules.
  const absolutePath = path.resolve(projectRoot, normalized);
  const stats = statSync(absolutePath, { throwIfNoEntry: false });
  if (stats !== undefined) {
    const onDisk = onDiskRelativePath(projectRoot, absolutePath) ?? normalized;
    if (stats.isDirectory()) {
      const prefix = `${onDisk}/`;
      return (file) => file.startsWith(prefix);
    }
    return (file) => file === onDisk;
  }
  if (GLOB_SYNTAX.test(normalized)) {
    // Globs keep the test glob grammar: case-sensitive on every OS.
    const glob = compileGlob(normalized);
    return (file) => matchesGlob(glob, file);
  }
  return nameMatcher(normalized);
}

/**
 * Matches a positional that names no existing entry the way people type file
 * names: the whole root-relative path, a trailing run of its segments, or the
 * base name with every extension dropped when the positional could be one.
 * Mid-segment substrings never match, so `ests/a.e2e.ts` selects nothing.
 */
function nameMatcher(name: string): (file: string) => boolean {
  const suffix = `/${name}`;
  const bareName = !name.includes('/') && !name.includes('.');
  return (file) => {
    if (file === name || file.endsWith(suffix)) return true;
    if (!bareName) return false;
    const base = file.slice(file.lastIndexOf('/') + 1);
    const dot = base.indexOf('.');
    return (dot === -1 ? base : base.slice(0, dot)) === name;
  };
}

/** Builds one CollectedFile from an already-produced registration. */
export function collectFromRegistration(
  projectRoot: string,
  filePath: string,
  registration: ModuleRegistration,
  selected = true,
  lines?: readonly number[],
): CollectedFile {
  const file = relativeToRoot(projectRoot, filePath);
  return {
    file,
    absolutePath: path.resolve(projectRoot, file),
    registration,
    tests: toCollectedTests(file, filePath, registration, selected, lines),
    selected,
    ...(lines === undefined
      ? {}
      : {
          lines,
          declaredLines: registration.tests.flatMap((test) => (declaredIn(filePath, test.source) ? [test.source!.line] : [])),
        }),
  };
}

/**
 * A collection made of one registration supplied in memory instead of
 * discovered files: what `e2e explore` runs, whose one test has no file. The
 * virtual file name is what the report and the reporters show for it. With
 * `setups` (from `collectSetups`), the project's files come first, none of
 * them selected, so the setup test producing a session the registration
 * consumes runs as it would for `e2e run`. No positional is involved, so no
 * near miss or unmatched positional can exist.
 */
export function collectInMemory(
  projectRoot: string,
  file: string,
  registration: ModuleRegistration,
  setups?: Collection,
): Collection {
  const collected = collectFromRegistration(projectRoot, path.join(projectRoot, file), registration);
  const files = [...(setups?.files ?? []), collected];
  return {
    files,
    tests: files.flatMap((entry) => entry.tests),
    nearMisses: [],
    unmatchedPositionals: [],
    uncollected: setups?.uncollected ?? [],
  };
}

/**
 * Collects the files that declare setup tests needed by `sessions`: no file
 * is selected, so none of its ordinary tests runs, and a file that fails to
 * collect is kept in `uncollected` rather than failing the run.
 */
export async function collectSetups(config: ResolvedConfig, sessions: readonly string[]): Promise<Collection> {
  const files: CollectedFile[] = [];
  const uncollected: UncollectedFile[] = [];
  if (sessions.length > 0) {
    const discovered = discoverFiles(config.projectRoot, config.tests);
    await collectSetupProducers(config, discovered, new Set(), sessions, files, uncollected, undefined, false);
    sortByDiscovered(files, discovered);
    sortByDiscovered(uncollected, discovered);
  }
  return { files, tests: files.flatMap((entry) => entry.tests), nearMisses: [], unmatchedPositionals: [], uncollected };
}

function sortByDiscovered<T extends { readonly file: string }>(entries: T[], discovered: readonly string[]): void {
  const order = new Map(discovered.map((file, index) => [file, index]));
  entries.sort((left, right) => (order.get(left.file) ?? 0) - (order.get(right.file) ?? 0));
}

async function collectSetupProducers(
  config: ResolvedConfig,
  discovered: readonly string[],
  imported: Set<string>,
  required: readonly string[],
  files: CollectedFile[],
  uncollected: UncollectedFile[],
  graph: string | undefined,
  allowUncollected: boolean,
): Promise<void> {
  const missing = (): string[] => {
    const produced = new Set<string>();
    for (const file of files) {
      for (const test of file.tests) {
        if (test.kind === 'setup') for (const session of test.sessions) produced.add(session);
      }
    }
    return required.filter((session) => !produced.has(session));
  };
  if (missing().length === 0) return;
  const candidates = discovered.filter((file) => !imported.has(file));
  const scan = await scanSetupFiles(config.projectRoot, candidates, missing());
  const importUntilProduced = async (batch: readonly string[]): Promise<void> => {
    for (const file of batch) {
      if (missing().length === 0) return;
      if (imported.has(file)) continue;
      imported.add(file);
      const result = await collectFiles(config, [file], () => false, true, allowUncollected, new Map(), graph);
      files.push(...result.files);
      uncollected.push(...result.uncollected);
    }
  };
  // shortcut: 动态 session 名无法从文本定位，回退仅检查声明 test.setup( 的文件，setup 声明文件过多时需升级为静态索引
  await importUntilProduced(scan.named);
  if (missing().length > 0) {
    const named = new Set(scan.named);
    await importUntilProduced(scan.setupFiles.filter((file) => !named.has(file)));
  }
}

/**
 * A literal prefix as a project-root-relative path discovered files can be
 * compared against. A prefix that is absolute or needs path normalization is
 * resolved only when it stays inside the root, so the narrowed collection
 * selects exactly the files a `startsWith` over discovered paths would.
 */
function collectionPrefix(projectRoot: string, prefix: string): string {
  const normalized = prefix.replaceAll('\\', '/').replace(/^\.\//, '');
  if (normalized === '') return '';
  const trailingSlash = normalized.endsWith('/');
  const body = trailingSlash ? normalized.slice(0, -1) : normalized;
  const absolute = path.isAbsolute(body);
  // A relative prefix with `.` or `..` stays literal; an absolute one is a
  // resolved path, whose POSIX form starts with the root separator.
  const segments = body.split('/');
  if (!absolute && segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return normalized;
  let relative: string;
  try {
    relative = relativeToRoot(projectRoot, absolute ? path.normalize(body) : path.resolve(projectRoot, body));
  } catch {
    return normalized;
  }
  return trailingSlash ? `${relative}/` : relative;
}

/**
 * Runs collection: resolves globs, sorts matched files by code point, imports
 * each needed module once in the collection realm, and records which files
 * any positional arguments selected. By default only files selected by
 * positionals or a prefix are imported, plus the setup files that produce
 * sessions those selected tests consume; `importSelectedOnly = false` imports
 * every discovered file. A collection error in a selected file, or anywhere
 * in an unnarrowed run, fails the run; one in an unselected setup candidate
 * is kept in `uncollected`, so a half-written file elsewhere in the suite
 * does not stop `e2e run tests/one.e2e.ts`. `prefix` narrows the same way for
 * a caller naming a literal path prefix, such as `e2e list --prefix`.
 * `allowUncollected` keeps a selected file's failure in `uncollected` too,
 * for a caller that lists rather than runs.
 */
export async function collect(
  config: ResolvedConfig,
  positionals: readonly string[] = [],
  graph?: string,
  prefix?: string,
  allowUncollected = false,
  importSelectedOnly = true,
): Promise<Collection> {
  const discovered = discoverFiles(config.projectRoot, config.tests);
  const { files: positionalFiles, unmatched, lines } = selectPositionals(config.projectRoot, discovered, positionals);
  const narrowedTo = prefix === undefined ? undefined : collectionPrefix(config.projectRoot, prefix);
  const selectedFiles = narrowedTo === undefined ? positionalFiles : positionalFiles.filter((file) => file.startsWith(narrowedTo));
  const selected = new Set(selectedFiles);
  const narrowed = positionals.length > 0 || (narrowedTo !== undefined && narrowedTo !== '');
  const importable = importSelectedOnly ? selectedFiles : discovered;
  const { files, uncollected } = await collectFiles(
    config,
    importable,
    (file) => selected.has(file),
    // An empty prefix selects every discovered file, so a failure in any of
    // them still fails the list unless the caller allows it.
    narrowed,
    allowUncollected,
    lines,
    graph,
  );
  if (narrowed && importable.length < discovered.length) {
    const required = new Set<string>();
    for (const entry of files) {
      for (const test of entry.tests) {
        if (!test.selected) continue;
        for (const session of consumedSessionsOfTest(test)) required.add(session);
      }
    }
    if (required.size > 0) {
      const imported = new Set(importable);
      await collectSetupProducers(config, discovered, imported, [...required], files, uncollected, graph, allowUncollected);
      sortByDiscovered(files, discovered);
      sortByDiscovered(uncollected, discovered);
    }
  }
  return {
    files,
    tests: files.flatMap((file) => file.tests),
    nearMisses: discovered.length === 0 ? findNearMissTestFiles(config.projectRoot, config.tests) : [],
    unmatchedPositionals: unmatched,
    uncollected,
  };
}

/** A `CollectionError` from this module copy or the one a test file's imports loaded. */
function isCollectionError(cause: unknown): cause is Error {
  return isE2EError(cause) && cause.code === 'COLLECTION_ERROR';
}

/**
 * Imports each discovered file once in the collection realm, with the
 * project files it imports evaluated afresh in `graph` when one is named,
 * shared by every file of the run. A collection error in a selected file,
 * or in any file of a run nothing narrowed, throws; one in a file a
 * narrowed run left unselected, or in any file when `allowUncollected` is
 * set, is kept in `uncollected`.
 */
async function collectFiles(
  config: ResolvedConfig,
  discovered: readonly string[],
  isSelected: (file: string) => boolean,
  narrowed: boolean,
  allowUncollected: boolean,
  lines: ReadonlyMap<string, readonly number[]>,
  graph: string | undefined,
): Promise<{ files: CollectedFile[]; uncollected: UncollectedFile[] }> {
  const files: CollectedFile[] = [];
  const uncollected: UncollectedFile[] = [];
  const { redact } = staticSecretLedger(config.allSecrets);
  for (const file of discovered) {
    const absolutePath = path.join(config.projectRoot, file);
    const skippable = allowUncollected || (narrowed && !isSelected(file));
    let registration: ModuleRegistration;
    try {
      registration = await collectFile(absolutePath, 'collect', redact, graph, config);
    } catch (cause) {
      if (isVersionSkewError(cause)) {
        throw cause instanceof ConfigurationError ? cause : new ConfigurationError(cause.code, cause.message, { cause });
      }
      if (skippable) {
        uncollected.push({ file, reason: truncateUtf8(isCollectionError(cause) ? cause.message : explainModuleError(cause, absolutePath), MAX_UNCOLLECTED_REASON_BYTES) });
        continue;
      }
      // A registration error names the option but not the module it came from.
      if (isCollectionError(cause)) throw new CollectionError(`${declarationSite(cause, config.projectRoot, file)}: ${cause.message}`, { cause });
      throw new CollectionError(
        `failed to collect ${file}: ${explainModuleError(cause, absolutePath)}`,
        { cause },
      );
    }
    try {
      files.push(collectFromRegistration(config.projectRoot, absolutePath, registration, isSelected(file), lines.get(file)));
    } catch (cause) {
      if (!skippable || !isCollectionError(cause)) throw cause;
      uncollected.push({ file, reason: truncateUtf8(cause.message, MAX_UNCOLLECTED_REASON_BYTES) });
    }
  }
  return { files, uncollected };
}
