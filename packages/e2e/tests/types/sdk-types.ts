/**
 * Compile-time assertions on the public SDK surface. Never executed: `tsc`
 * (the package `typecheck` script) is the test, and every `@ts-expect-error`
 * below must stay necessary.
 */

import { z } from 'zod';
import { ctrf, json, junit, line, list as listReporter, markdown } from '../../src/reporters.ts';
import {
  credentials,
  createTest,
  defineConfig,
  defineService,
  expect,
  secrets,
  unique,
  test,
  type ActionDetails,
  type ActionOptions,
  type ActionEvent,
  type ActionName,
  type Agent,
  type APIRequest,
  type WebResponse,
  type App,
  type AppScreenshotOptions,
  type ArtifactStore,
  type AsyncExpectation,
  type Context as TestContext,
  type E2EConfig,
  type ExecutorVerb,
  type FinishedRun,
  type KeyModifier,
  type Locator,
  type ModelInstance,
  type PointDragResult,
  type PointHit,
  type PointTapResult,
  type PollExpectation,
  type RecordingMode,
  type Reporter,
  type Role,
  type RoleAlias,
  type RunEvent,
  type RunEventOf,
  type RunExitCode,
  type RunStatus,
  type Screen,
  type ScreenshotAnnotation,
  type Secret,
  type StepExecutor,
  type StepExecutorContext,
  type StepVerdict,
  type StepTurn,
  type StoredArtifact,
  type StoredArtifactLink,
  type Target,
  type TargetApp,
  type TestFilter,
  type TestFilterCandidate,
  type TestFilterContext,
  type TestOptions,
  type TestRegistrar,
  type EachRegistrar,
  type Unique,
  type CacheStore,
  type Credential,
  type ExecutorObservation,
  type SessionFixtures,
  type ValueExpectation,
  type StandardSchemaV1,
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  foldLastRun,
} from '../../src/index.ts';
import type {
  AnyEngineExtension,
  Engine,
  EngineApp,
  EngineCall,
  EngineDisposeOptions,
  EngineExtension,
  EngineHandle,
  EngineObserveOptions,
  EngineOpenOptions,
  EngineSessionHandle,
  EngineSnapshot,
  EngineStepFactory,
  EngineWorker,
} from '../../src/engine/index.ts';
import {
  BASE_RULES,
  createGrammarTools,
  createToolLoopExecutor,
  createVerdictTool,
  defineTool,
  getToolContext,
  isRuntimeHardStop,
  redactSecrets,
  redactStepText,
  registerProviderKey,
  registerProviderKeys,
  VERDICT_RULES,
  type ScreenOutput,
} from '../../src/agent/public.ts';
import type { AgentToolFactory, Report, ServiceValues, TestFixtures, WorkerFixtures } from '../../src/index.ts';
import type { ToolSet } from 'ai';
import type { LanguageModelV2, LanguageModelV3, LanguageModelV4 } from '@ai-sdk/provider';
import { chatgpt } from '../../src/oauth/chatgpt.ts';
import { copilot } from '../../src/oauth/copilot.ts';
import { grok } from '../../src/oauth/grok.ts';
import { opencodeConsole } from '../../src/oauth/opencode-console.ts';
import {
  builtInAgent, defineExecutor, type CacheStore as CoreCacheStore, type StepExecutor as CoreStepExecutor,
} from '@e2e-dev/core/agent';
import { launch, secrets as coreSecrets, type Context, type WindowContext, type Secrets as CoreSecrets } from '@e2e-dev/core';
import { web as webEngine, type FrameScreen, type WebFixtures, type WebScreen } from '@e2e-dev/web';
import type { WindowScreen } from '@e2e-dev/core';
import { engineBrand, expectationBrand, locatorBrand, secretBrand } from '@e2e-dev/core/lib/internal/brands';
import { callAborted, CallBudget, defineEngine, raceAbort, translateCallFailure, waitDeadline, type CallFailureTranslation } from '../../src/engine/index.ts';
// @ts-expect-error isDefinedTool left e2e/agent: config loading checks each tools entry itself
import { isDefinedTool } from '../../src/agent/public.ts';
// @ts-expect-error createAgent left e2e/agent: an agents entry is the plain object it took
import { createAgent } from '../../src/agent/public.ts';
// @ts-expect-error BLOCKABLE_CODES left e2e: a blocked verdict carries any code the errors reference marks blocked
import { BLOCKABLE_CODES } from '../../src/index.ts';
// @ts-expect-error list is e2e/runner: importing e2e does not load the runner
import { list as listFromE2E } from '../../src/index.ts';
// @ts-expect-error suite execution belongs to e2e/runner, not the test SDK
import { run as runFromE2E } from '../../src/index.ts';
// @ts-expect-error exploration belongs to e2e/runner, not the test SDK
import { explore as exploreFromE2E } from '../../src/index.ts';
// @ts-expect-error openHost was removed from e2e/runner: use launch() from @e2e-dev/core
import { openHost as removedOpenHost } from '../../src/runner.ts';
import {
  ConfigurationError,
  explore,
  type ExploreOptions,
  type ExploreResult,
  isE2EError,
  list,
  type ListedPair,
  type ListOptions,
  type ListResult,
  run,
  runDynamic,
  type DynamicRun,
  type RunEventSink,
  type RunOptions,
  type RunResult,
  type SerializedError,
  type StepProgress,
} from '../../src/runner.ts';

isDefinedTool;
createAgent;
BLOCKABLE_CODES;
listFromE2E;
runFromE2E;
exploreFromE2E;
removedOpenHost;

declare const agent: Agent;
declare const appFixture: App;
declare const remoteStore: CacheStore;
// @ts-expect-error TraceCacheStore is CacheStore: the store serves the replay cache
declare const renamedStore: import('../../src/index.ts').TraceCacheStore;
renamedStore;
declare const artifactStore: ArtifactStore;
const toolContext = getToolContext({});
void toolContext.observe({ tree: true });
// @ts-expect-error project tools have no computed-style reader
void toolContext.read;
declare const asyncExpectation: AsyncExpectation;
declare const screen: Screen;
declare const engine: EngineHandle;
declare const targets: readonly Target[];
// The worker of the toy engines below: an engine's start returns a worker, and its open, a handle with the operations.
declare const toyWorker: EngineWorker<EngineExtension<{}, {}, {}>>;
const toyStart = async (): Promise<EngineWorker<EngineExtension<{}, {}, {}>>> => toyWorker;
type ToyEngine = Engine<undefined, string>;
/** A start whose every handle adds what `extend` builds, as a handle's own `extend` does. */
declare function startExtending<const Extension extends AnyEngineExtension>(extend: (step: EngineStepFactory, screen: Screen) => Extension): () => Promise<EngineWorker<Extension>>;

void (async () => {
  await appFixture.startRecording({ name: 'dialog' });
  const [video] = await appFixture.stopRecording();
  // A recording returns at least one video, so the first needs no undefined check.
  if ('path' in video) video.path satisfies string;
  else video.url satisfies string;
  // @ts-expect-error a video is a file or a link; narrow before reading the path
  void video.path;
})();

void (screen.tree() satisfies Promise<string>);
void (screen.debug({ timeout: 1000 }) satisfies Promise<void>);
// @ts-expect-error tree reads the whole screen; a locator does not scope it
void screen.getByRole('list').tree();
void (screen.pause() satisfies Promise<void>);
// @ts-expect-error pause stops the whole test, so a locator doesn't scope it
void screen.getByRole('list').pause();
// @ts-expect-error pause doesn't take options
void screen.pause({ timeout: 1000 });

// Every dispose takes the same options: a cleanup signal and its budget, and on a worker handed to its replacement, reuseSignal.
declare const disposeOptions: EngineDisposeOptions;
disposeOptions.reuseSignal satisfies AbortSignal | undefined;
({ signal: disposeOptions.signal, reuseSignal: new AbortController().signal }) satisfies EngineDisposeOptions;
// @ts-expect-error reuse is a revocable permission, not a yes or no: a parent gone mid-dispose revokes it.
({ signal: disposeOptions.signal, reuseSignal: true }) satisfies EngineDisposeOptions;
// @ts-expect-error reuse permission cannot be reassigned by an engine.
disposeOptions.reuseSignal = new AbortController().signal;
// The signal still aborts a dispose; the budget it aborts at is told too, so a dispose can split it.
disposeOptions.timeoutMs satisfies number | undefined;
({ signal: disposeOptions.signal, timeoutMs: 100 }) satisfies EngineDisposeOptions;
// An engine starts a worker, and each test's handle is one the worker opens: the handle's dispose ends it.
({ name: 'toy', version: '1.0.0', platform: 'web', start: toyStart }) satisfies ToyEngine;
// An engine without start opens handles that declare nothing, for tests that drive no UI.
({ name: 'toy', version: '1.0.0', platform: 'web' }) satisfies ToyEngine;
// @ts-expect-error there is no attempt lifecycle: open begins a handle and its dispose ends it
({ name: 'toy', version: '1.0.0', platform: 'web', start: toyStart, async endAttempt() {} }) satisfies ToyEngine;
// Every operation is a member of the handle open returns, and takes its call last.
({ back: async (call: EngineCall) => void call.timeoutMs, dispose: async () => {} }) satisfies EngineSessionHandle;
// @ts-expect-error CSS inspection is outside the engine contract
'readStyle' satisfies keyof EngineSessionHandle;
// @ts-expect-error an operation is the handle's, never the engine's
({ name: 'toy', version: '1.0.0', platform: 'web', start: toyStart, back: async (call: EngineCall) => void call.timeoutMs }) satisfies ToyEngine;
({
  // @ts-expect-error a handle's operation takes no handle: the call is its only parameter
  back: async (handle: EngineSessionHandle, call: EngineCall) => void [handle, call.timeoutMs],
  dispose: async () => {},
}) satisfies EngineSessionHandle;

({ pixels: false, pixelFallback: true }) satisfies EngineObserveOptions;
interface CustomSnapshot extends EngineSnapshot { readonly projectMetadata?: string }
interface CustomExecutorObservation extends ExecutorObservation { readonly projectMetadata?: string }
declare const customSnapshot: CustomSnapshot;
declare const customExecutorObservation: CustomExecutorObservation;
customSnapshot satisfies EngineSnapshot;
customExecutorObservation satisfies ExecutorObservation;
declare const engineSnapshot: EngineSnapshot;
engineSnapshot.treeUnavailable satisfies true | undefined;
// @ts-expect-error unavailable semantics are explicitly true or absent, never a separate false state.
({ ...engineSnapshot, treeUnavailable: false }) satisfies EngineSnapshot;
// The measured keyboard is a yes or no, or absent when the engine did not measure it.
engineSnapshot.keyboardVisible satisfies boolean | undefined;
customExecutorObservation.keyboardVisible satisfies boolean | undefined;
// @ts-expect-error the keyboard state carries no band or reason, only whether one is showing.
({ ...engineSnapshot, keyboardVisible: { kind: 'visible' } }) satisfies EngineSnapshot;

// There is no implicit target: a config names at least one, and the type says so before the loader does.
// @ts-expect-error targets is required
({ cache: 'read-write' }) satisfies E2EConfig;
({ targets, cache: 'read-write' }) satisfies E2EConfig;
({ targets, failOnSkippedFailure: true }) satisfies E2EConfig;
({ targets, maxDuration: 900_000 }) satisfies E2EConfig;
({ targets, telemetry: false }) satisfies E2EConfig;
// @ts-expect-error telemetry is a boolean
({ targets, telemetry: 'off' }) satisfies E2EConfig;
({ targets: [{ engine, fullyParallel: false }], fullyParallel: true }) satisfies E2EConfig;
({ targets, snapshotPathTemplate: '__screenshots__/{testFilePath}/{arg}{ext}' }) satisfies E2EConfig;
({ targets, toPass: { timeout: 200, intervals: [10, 20] } }) satisfies E2EConfig;
// @ts-expect-error Only timeout and intervals are valid in toPass config.
({ targets, toPass: { timeout: 200, interval: 10 } }) satisfies E2EConfig;
({ targets, expect: { timeout: 250, toPass: { timeout: 200, intervals: [10, 20] } } }) satisfies E2EConfig;
// @ts-expect-error The deadline under expect is timeout.
({ targets, expect: { assertionTimeout: 250 } }) satisfies E2EConfig;
({ targets, expect: { toHaveScreenshot: { threshold: 0.1, maxDiffPixels: 10, maxDiffPixelRatio: 0.01 } } }) satisfies E2EConfig;
// @ts-expect-error Only the tolerance options are valid in expect.toHaveScreenshot config.
({ targets, expect: { toHaveScreenshot: { mask: [] } } }) satisfies E2EConfig;
({ targets, cache: { mode: 'read-only', store: remoteStore, dir: 'shared-cache' } }) satisfies E2EConfig;
// @ts-expect-error ignoreSnapshots is a boolean.
({ targets, ignoreSnapshots: 'linux' }) satisfies E2EConfig;
({ targets, ignoreSnapshots: process.platform !== 'linux' }) satisfies E2EConfig;
// @ts-expect-error every target names the engine that drives it
({ targets: [{ name: 'api' }] }) satisfies E2EConfig;
// @ts-expect-error a target's platform is its engine's; the target declares none
({ targets: [{ engine, platform: 'ios' }] }) satisfies E2EConfig;
// A target carries at most one shared login: an account, a sign-in, and a check.
declare const sharedLogin: NonNullable<Target['session']>;
sharedLogin.account satisfies string;
sharedLogin.login satisfies (fixtures: SessionFixtures, credential: Credential) => Promise<void>;
sharedLogin.check satisfies (fixtures: SessionFixtures, credential: Credential) => Promise<boolean>;
// @ts-expect-error check answers whether the state still works, not a replacement
({ ...sharedLogin, check: async () => 'yes' }) satisfies Target['session'];
// @ts-expect-error login is what signs in; check alone cannot
({ account: 'admin', check: async () => true }) satisfies Target['session'];
// @ts-expect-error specVersion is gone; the runner version is the format version
({ targets, specVersion: '0.1' }) satisfies E2EConfig;
// A target takes its platform from its engine.
({ targets: [{ engine }] }) satisfies E2EConfig;
({
  targets: [{ engine, app: { url: 'http://localhost:3000', command: { executable: 'pnpm', args: ['dev'] }, readyUrl: 'http://localhost:3000/health' } }],
}) satisfies E2EConfig;
({
  targets: [{ engine, app: { bundleId: 'dev.shop.app', appPath: './build/Shop.app', launchArguments: ['-e2e'], permissions: { camera: 'grant' } } }],
}) satisfies E2EConfig;
({ targets: [{ engine, app: { bundleId: 'dev.shop.app', permissions: 'all' } }] }) satisfies E2EConfig;
// @ts-expect-error a permission is granted, denied, or reset; there is no `allow`
({ targets: [{ engine, app: { bundleId: 'dev.shop.app', permissions: { camera: 'allow' } } }] }) satisfies E2EConfig;
// @ts-expect-error `'all'` is the one shorthand; anything else names each permission
({ targets: [{ engine, app: { bundleId: 'dev.shop.app', permissions: 'every' } }] }) satisfies E2EConfig;
// @ts-expect-error launch arguments are the strings the launch command takes
({ targets: [{ engine, app: { bundleId: 'dev.shop.app', launchArguments: [1] } }] }) satisfies E2EConfig;
// An object value is a string, number, boolean, or list of strings, or undefined straight from the environment.
declare const tokenFromEnv: string | undefined;
({
  targets: [{ engine, app: { bundleId: 'dev.shop.app', launchArguments: { AppleLanguages: ['fr'], AppleLocale: 'fr_FR', e2e: true, retries: 3, token: tokenFromEnv } } }],
}) satisfies E2EConfig;
// @ts-expect-error an object value is flat: no nested object
({ targets: [{ engine, app: { bundleId: 'dev.shop.app', launchArguments: { locale: { language: 'fr' } } } }] }) satisfies E2EConfig;
// @ts-expect-error a list value holds strings only
({ targets: [{ engine, app: { bundleId: 'dev.shop.app', launchArguments: { languages: [1] } } }] }) satisfies E2EConfig;
// An engine reads the app as the target declares it: core resolves only the origin and site of its url.
declare const engineApp: EngineApp;
engineApp.origin satisfies string | undefined;
engineApp.declared.url satisfies string | undefined;
engineApp.declared['launchArguments'] satisfies unknown;
// @ts-expect-error launch arguments are the engine's to read off the declaration, never resolved for it
void engineApp.launchArgumentValues;
// An engine is told at validate when the target's app is a file, and refuses it there if it cannot open one.
({
  name: 'toy', version: '1.0.0', platform: 'web', start: toyStart,
  validate: (app, { fileApp }) => void [app.url, fileApp satisfies boolean | undefined],
}) satisfies ToyEngine;
// @ts-expect-error there is no fileApps declaration: validate refuses a file app
({ name: 'toy', version: '1.0.0', platform: 'web', start: toyStart, fileApps: true }) satisfies ToyEngine;

// @ts-expect-error the app URL is the target's app.url, not a key of the target itself
({ targets: [{ engine, url: 'http://localhost:3000' }] }) satisfies E2EConfig;
// @ts-expect-error an engine only drives the app: the target declares it
({ name: 'toy', version: '1.0.0', platform: 'web', start: toyStart, app: { url: 'http://localhost:3000' } }) satisfies ToyEngine;
// validate checks the declaration at config load and may name the app a saved session binds to.
({
  name: 'toy', version: '1.0.0', platform: 'ios', start: toyStart,
  validate: (app) => ({ appIdentity: String(app['bundleId']) }),
}) satisfies ToyEngine;
// @ts-expect-error validateApp is validate
({ name: 'toy', version: '1.0.0', platform: 'ios', start: toyStart, validateApp: () => {} }) satisfies ToyEngine;
// @ts-expect-error there is no grantsAllPermissions: an engine reads app.permissions as declared, 'all' included
({ name: 'toy', version: '1.0.0', platform: 'ios', start: toyStart, grantsAllPermissions: true }) satisfies ToyEngine;
// prepare provisions at most maxWorkers and hands each worker its entry, which start reads as WorkerData.
const leasedEngine = defineEngine({
  name: 'leased', version: '1.0.0', platform: 'ios',
  prepare: async ({ maxWorkers }) => ({ workers: Array.from({ length: maxWorkers }, (_, slot) => ({ slot })) }),
  start: async ({ worker }) => {
    worker satisfies { readonly slot: number } | undefined;
    return toyWorker;
  },
});
void (leasedEngine satisfies EngineHandle<{ slot: number }, 'ios', {}>);
// A prepare() entry crosses to a worker process as JSON, so worker data that JSON loses does not compile.
// @ts-expect-error a URL is a class instance: JSON writes it as a string, and the worker reads no URL
defineEngine({
  name: 'leased', version: '1.0.0', platform: 'ios', start: async () => toyWorker,
  prepare: async () => ({ workers: [{ grid: new URL('https://grid.example.com') }] }),
});
// @ts-expect-error a function does not cross to a worker process
defineEngine({
  name: 'leased', version: '1.0.0', platform: 'ios', start: async () => toyWorker,
  prepare: async () => ({ workers: [{ connect: () => undefined }] }),
});
interface DeviceEntry {
  readonly device: string;
  readonly lock?: string | undefined;
  readonly ports: readonly number[];
}
// An interface of JSON fields, optional ones included, is worker data.
defineEngine({
  name: 'leased', version: '1.0.0', platform: 'ios', start: async () => toyWorker,
  prepare: async (): Promise<{ workers: DeviceEntry[] }> => ({ workers: [{ device: 'A', ports: [4723] }] }),
});
// @ts-expect-error there is no selectsDevice: `e2e run --device` sets E2E_DEVICE, which an engine reads itself
({ name: 'toy', version: '1.0.0', platform: 'ios', start: toyStart, selectsDevice: true }) satisfies ToyEngine;
// @ts-expect-error a target declares its app; there is no services list in this version
({ targets: [{ engine, app: { url: 'http://localhost:3000' }, services: [] }] }) satisfies E2EConfig;
declare const model: ModelInstance;
// A model is the live AI SDK object: every LanguageModelV2 through V4 assigns, and so does a subscription constructor.
declare const modelV2: LanguageModelV2;
declare const modelV3: LanguageModelV3;
declare const modelV4: LanguageModelV4;
declare const subscriptionModel: ReturnType<typeof chatgpt>;
modelV2 satisfies ModelInstance;
modelV3 satisfies ModelInstance;
modelV4 satisfies ModelInstance;
subscriptionModel satisfies ModelInstance;
// @ts-expect-error the three id strings alone are not a model; the loader rejects an object without doGenerate
({ specificationVersion: 'v4', provider: 'openai', modelId: 'gpt-5.6-luna' }) satisfies ModelInstance;

// Secrets: a bare value or a provider; every handle is the same opaque Secret.
({ targets, secrets: { key: 'sk_test', totp: () => '123456' } }) satisfies E2EConfig;
// A secret may be undefined, like an env variable that may be unset: E2E_SECRET_KEY gives the value, or the config load fails.
({ targets, secrets: { key: process.env['STRIPE_KEY'] } }) satisfies E2EConfig;
// @ts-expect-error a secret is a string or a provider
({ targets, secrets: { key: 42 } }) satisfies E2EConfig;
secrets.get('key') satisfies Secret;
// @ts-expect-error an engine declares no secrets: open receives the app's basicAuth resolved
({ name: 'gated', version: '1.0.0', platform: 'web', start: toyStart, secrets: [secrets.get('key')] }) satisfies ToyEngine;
declare const openOptions: EngineOpenOptions;
openOptions.basicAuth?.password satisfies string | undefined;
// An engine reports what the app did as events on the handle open made: a closed set of types and levels.
openOptions.onEvent?.({ type: 'network', method: 'GET', url: '/api/todos', status: 500, statusText: 'Internal Server Error' });
openOptions.onEvent?.({ type: 'console', level: 'error', text: 'boom' });
// @ts-expect-error a console level is a closed union.
openOptions.onEvent?.({ type: 'console', level: 'debug', text: 'boom' });
// @ts-expect-error where the app went is a navigation event, not a console line.
openOptions.onEvent?.({ type: 'console', level: 'info', line: 'navigated to /login' });
openOptions.onEvent?.({ type: 'navigation', line: 'navigated to /login' });
openOptions.onEvent?.({ type: 'error', error: new Error('a route handler threw') });
// @ts-expect-error a failure no step awaited is an error event, not a callback of its own.
openOptions.onError?.(new Error('a route handler threw'));
declare const actCache: NonNullable<Awaited<ReturnType<Agent['act']>>['cache']>;
actCache.entry satisfies string | undefined;
actCache.recordedBy satisfies { readonly provider: string; readonly model: string } | undefined;
// @ts-expect-error a recording model id must be a string.
({ provider: 'test', model: 1 }) satisfies NonNullable<typeof actCache.recordedBy>;
// @ts-expect-error what became of the recording is known once the attempt ends, so only the report has it.
void actCache.write;
credentials.user('admin').password satisfies Secret;
({ targets, credentials: { admin: { username: 'admin', password: () => 'admin-pass' } } }) satisfies E2EConfig;
// @ts-expect-error only password may be a provider function; username is a plain string.
({ targets, credentials: { admin: { username: () => 'admin', password: 'admin-pass' } } }) satisfies E2EConfig;
// @ts-expect-error a Secret has no plaintext accessor.
secrets.get('key').value;
void screen.getByLabel('Key').fill(secrets.get('key'));
// @ts-expect-error a Secret is never typed as keystrokes; fill it.
void screen.getByLabel('Key').pressSequentially(secrets.get('key'));
void screen.getByLabel('City').pressSequentially('War', { delay: 50 });
void agent.act('use the key', { params: { apiKey: secrets.get('key') } });
// A run-unique value is marked, not inferred; the model still sees the string.
unique('E2E Company') satisfies Unique;
void agent.act('create {name}', { params: { name: unique(`E2E ${Date.now()}`), owner: { email: unique('a@b.test') } } });
// @ts-expect-error unique() marks a string.
unique(7);
({ targets, agents: { default: { model }, ux: { context: 'Review the UX.' } } }) satisfies E2EConfig;
// @ts-expect-error a model is an AI SDK instance the config constructs; the runner implies no gateway for a string
({ targets, agents: { default: { model: 'openai/gpt-5.6-luna-fast' } } }) satisfies E2EConfig;
// @ts-expect-error agents are named: agents.default is what agent held
({ targets, agent: { model } }) satisfies E2EConfig;
({ targets: [{ name: 'phone', engine }] }) satisfies E2EConfig;
// @ts-expect-error cache mode is a closed union
({ targets, cache: 'sometimes' }) satisfies E2EConfig;
({ targets, artifacts: { store: artifactStore } }) satisfies E2EConfig;
// @ts-expect-error artifacts no longer lists kinds; trace and video choose the recordings
({ targets, artifacts: ['screenshot', 'trace'] }) satisfies E2EConfig;
// @ts-expect-error artifacts.kinds was removed
({ targets, artifacts: { kinds: ['trace'], store: artifactStore } }) satisfies E2EConfig;
// @ts-expect-error artifacts.trace was removed; trace is a mode at the config root
({ targets, artifacts: { trace: { record: 'retries' } } }) satisfies E2EConfig;
// @ts-expect-error video retention moved to the video mode
({ targets, artifacts: { video: { retain: 'on-failure' } } }) satisfies E2EConfig;
({ targets, trace: 'on-all-retries', video: 'retain-on-failure' }) satisfies E2EConfig;
({ targets: [{ name: 'phone', engine, trace: 'off', video: 'on-first-retry' }], trace: 'on', video: 'off' }) satisfies E2EConfig;
'on-all-retries' satisfies RecordingMode;
// @ts-expect-error trace is a closed set of modes; record: 'retries' is on-all-retries
({ targets, trace: 'retries' }) satisfies E2EConfig;
// @ts-expect-error video is a closed set of modes
({ targets, video: 'sometimes' }) satisfies E2EConfig;
// @ts-expect-error video is a mode, not a boolean
({ targets, video: true }) satisfies E2EConfig;
// @ts-expect-error trace is a mode, not a boolean
({ targets: [{ name: 'phone', engine, trace: true }] }) satisfies E2EConfig;
({ put: async (artifact) => ({ ref: artifact.startedAt ?? artifact.sha256 }) }) satisfies ArtifactStore;
// A store streams the file and hands the run's signal to its request; `bytes` stays readable while deprecated.
({ put: async (artifact, { signal }) => ({ ref: `${artifact.file}:${String(signal.aborted)}:${artifact.bytes.byteLength}` }) }) satisfies ArtifactStore;
// @ts-expect-error the file path is read-only
((artifact: StoredArtifact) => { artifact.file = '/tmp/x'; });
({
  put: async (artifact) => ({ ref: artifact.sha256 }),
  putLink: async (link: StoredArtifactLink) => ({ ref: `${link.url}#${link.attemptId}@${link.startedAt}` }),
}) satisfies ArtifactStore;
({ kind: 'video', url: 'https://r.example/a.mp4', mediaType: 'video/mp4', redaction: 'incomplete', runId: 'r', testId: 't', attemptId: 'a', startedAt: '2026-01-01T00:00:00.000Z' }) satisfies StoredArtifactLink;
// @ts-expect-error a link has no bytes, and only video links exist
({ kind: 'trace', url: 'https://r.example/a.zip', mediaType: 'application/zip', redaction: 'incomplete', runId: 'r', testId: 't', attemptId: 'a', startedAt: '2026-01-01T00:00:00.000Z' }) satisfies StoredArtifactLink;
({ targets, output: 'results/e2e' }) satisfies E2EConfig;
// @ts-expect-error output is one directory
({ targets, output: ['a', 'b'] }) satisfies E2EConfig;
declare const reporter: Reporter;
({ targets, reporters: ['list', reporter] }) satisfies E2EConfig;
({ targets, reporters: ['dot'] }) satisfies E2EConfig;
({ targets, reporters: ['line'] }) satisfies E2EConfig;
({ targets, reporters: [line({ stream: 'stderr' })] }) satisfies E2EConfig;
({ targets, reporters: [reporter] }) satisfies E2EConfig;
({
  name: 'upload',
  onEvent: (event: RunEvent) => void event.seq,
  onRunFinished: async (finished) => [{ label: 'Results', text: finished.report.run.id }],
}) satisfies Reporter;
declare const runEvent: RunEvent;
// The CI service is an open set of names, not a closed union.
'jenkins' satisfies NonNullable<NonNullable<Extract<RunEvent, { type: 'run-started' }>['ci']>['provider']>;
if (runEvent.type === 'step') {
  runEvent.progress.identity?.attemptId satisfies string | undefined;
  runEvent.progress.identity?.attemptIndex satisfies number | undefined;
  runEvent.progress.identity?.stepId satisfies string | undefined;
  runEvent.progress.identity?.stepIndex satisfies number | undefined;
  if (runEvent.progress.phase === 'end') {
    runEvent.progress.error?.code satisfies string | undefined;
    runEvent.progress.explanation satisfies string | undefined;
  }
  // @ts-expect-error only the end phase carries the step error
  runEvent.progress.error;
}
// @ts-expect-error a reporter has a name
({ onRunFinished: async () => undefined }) satisfies Reporter;
// @ts-expect-error reporter ids are a closed union
({ targets, reporters: ['xunit'] }) satisfies E2EConfig;
// The built-ins are factories on the same contract, beside ids and a project's own reporters.
({ targets, reporters: [listReporter(), json(), junit({ outputFile: 'reports/junit.xml' }), markdown(), 'junit', reporter] }) satisfies E2EConfig;
// @ts-expect-error the junit reporter takes an outputFile, nothing else
junit({ output: 'reports' });
({ targets, reporters: ['ctrf', ctrf(), ctrf({ outputFile: 'reports/ctrf.json' })] }) satisfies E2EConfig;
// @ts-expect-error the ctrf reporter takes an outputFile, nothing else
ctrf({ output: 'reports' });
({
  name: 'dots',
  interactive: true,
  onEvent: (event) => {
    if (event.type === 'output') {
      void process[event.stream].write(`${event.target ?? 'runner'} ${event.pair?.testId ?? ''} ${event.text}`);
      // The runner's own output names no test.
      if (event.target === undefined) event.pair satisfies undefined;
    }
    if (event.type === 'collected') {
      event.repeatEach satisfies number;
      event.tests[0]?.titlePath satisfies readonly string[] | undefined;
      event.tests[0]?.source?.line satisfies number | undefined;
      event.tests[0]?.disposition satisfies 'run' | 'skip' | 'filtered' | undefined;
      event.tests[0]?.kind satisfies 'test' | 'setup' | undefined;
    }
    if (event.type === 'step' && event.progress.phase === 'start') {
      event.progress.source?.file satisfies string | undefined;
    }
    if (event.type === 'paused') {
      event.reason satisfies 'step' | 'pause';
      event.steps[0].label satisfies string;
      event.steps[0].source?.line satisfies number | undefined;
      event.attachId satisfies string;
      event.titlePath satisfies readonly string[];
      event.keys[0]?.does satisfies string | undefined;
      // @ts-expect-error reporters only observe a pause: the event has no way to answer it
      event.attach;
    }
    if (event.type === 'resumed') event.testId satisfies string;
  },
  onSummary: (rows, finished) => void process.stdout.write(`${rows.length} ${finished.report.run.status}\n`),
}) satisfies Reporter;
// @ts-expect-error output is an event, not a hook of its own
({ name: 'logs', onOutput: () => undefined }) satisfies Reporter;
({
  name: 'pages',
  reportFiles: async (finished) => [{ path: 'reports/run.txt', content: finished.report.run.status, label: 'Run' }],
}) satisfies Reporter;
// @ts-expect-error interactive is a flag
({ name: 'logs', interactive: 'stdout', onEvent: () => undefined }) satisfies Reporter;
// @ts-expect-error a report file holds text
({ name: 'pages', reportFiles: () => [{ path: 'run.bin', content: new Uint8Array() }] }) satisfies Reporter;

// A test filter is a named object under filters; it answers with the tests to leave out, each with a reason.
const areas = {
  name: 'areas',
  filter: (tests) => ({
    exclude: Object.fromEntries(tests.filter((candidate) => !candidate.tags.includes('auth')).map((candidate) => [candidate.id, 'the diff reaches none of its tags'])),
  }),
} satisfies TestFilter;
const jev = {
  name: 'jev',
  async filter(tests, { projectRoot, changes, signal, log, redact }) {
    log(`asking about ${tests.length} tests in ${projectRoot}, ${changes.root} against ${changes.base}`);
    signal satisfies AbortSignal;
    const exclude: Record<string, string> = {};
    for (const candidate of tests) exclude[candidate.id] = redact(`${candidate.file}: ${candidate.titlePath.join(' > ')}`);
    return { exclude, note: 'one call' };
  },
} satisfies TestFilter;
({ targets, filters: [areas, jev] }) satisfies E2EConfig;
// @ts-expect-error filters is a list, not a record of entries
({ targets, filters: { affected: areas } }) satisfies E2EConfig;
// @ts-expect-error a filter is an object with a name, not a bare function
({ targets, filters: [() => ({ exclude: {} })] }) satisfies E2EConfig;
// @ts-expect-error a filter has a name
({ targets, filters: [{ filter: () => ({ exclude: {} }) }] }) satisfies E2EConfig;
// @ts-expect-error a filter leaves tests out by id with a reason; it never lists the ones to keep
({ name: 'jev', filter: () => ({ keep: [] }) }) satisfies TestFilter;
// A filter may also score the tests it was handed, by id, from 0 to 1, so the likeliest to fail start first.
({ name: 'jev', filter: (tests) => ({ exclude: {}, relevance: Object.fromEntries(tests.map((candidate) => [candidate.id, 0.8])), note: 'one call' }) }) satisfies TestFilter;
// @ts-expect-error a score is a number, not a label
({ name: 'jev', filter: () => ({ exclude: {}, relevance: { 'tests/a.e2e.ts::a': 'high' } }) }) satisfies TestFilter;
// @ts-expect-error relevance is a record of scores by test id, not a list of ids
({ name: 'jev', filter: () => ({ exclude: {}, relevance: ['tests/a.e2e.ts::a'] }) }) satisfies TestFilter;
declare const filterCandidate: TestFilterCandidate;
// @ts-expect-error a candidate names a test, never its body
filterCandidate.fn;
// @ts-expect-error a candidate is read-only
filterCandidate.tags.push('smoke');
filterCandidate.setupFile satisfies string | undefined;
filterCandidate.setupFiles satisfies readonly string[] | undefined;
declare const filterContext: TestFilterContext;
// @ts-expect-error the change is read-only
filterContext.changes.files.push('src/a.ts');
filterContext.configFile satisfies string | undefined;
// @ts-expect-error a filter takes its tests read-only: the runner freezes them
({ name: 'sorts', filter: (tests: TestFilterCandidate[]) => ({ exclude: {}, note: `${tests.push(filterCandidate)}` }) }) satisfies TestFilter;
// Every name a public signature uses is importable, so a reporter or an executor can annotate what it reads.
declare const finishedRun: FinishedRun;
finishedRun.status satisfies RunStatus;
finishedRun.exitCode satisfies RunExitCode;
finishedRun.lastRun satisfies FinishedRun['report'] | undefined;
// A reporter folds a --last-failed rerun into the runs before it the way the runner does.
foldLastRun(finishedRun.report, finishedRun.lastRun ?? finishedRun.report) satisfies Report;
finishedRun.report.run.shard?.index satisfies number | undefined;
finishedRun.report.run.merge?.shardDurationMs satisfies number | undefined;
finishedRun.report.run.merge?.shards[0]?.configDigest satisfies string | undefined;
finishedRun.report.run.merge?.shards[0]?.exitCode satisfies RunExitCode | undefined;
finishedRun.report.run.systemLoad?.workers satisfies number | undefined;
finishedRun.report.run.systemLoad?.peakCgroupThrottledPercent satisfies number | undefined;
finishedRun.report.run.systemLoad?.warning satisfies string | undefined;
finishedRun.report.run.merge?.shards[0]?.systemLoad?.warning satisfies string | undefined;
declare const runFinished: RunEventOf<'run-finished'>;
runFinished.systemLoad satisfies Report['run']['systemLoad'];
// @ts-expect-error a load reading is a number, never a label
'high' satisfies NonNullable<Report['run']['systemLoad']>['peakCpuPercent'];
// @ts-expect-error the shard marker is set or absent, never false
({ cause: 'filtered', reason: 'outside the shard', otherShard: false }) satisfies NonNullable<Report['run']['results'][number]['skip']>;
// @ts-expect-error the run status is a closed union
'skipped' satisfies RunStatus;
// @ts-expect-error the exit codes are the closed set a run ends with
5 satisfies RunExitCode;
declare const executorContext: StepExecutorContext;
// @ts-expect-error executors have no computed-style reader
void executorContext.read;
executorContext.target.verbs satisfies ReadonlySet<ExecutorVerb>;
executorContext.attempt.titlePath satisfies readonly string[];
'tapAt' satisfies ExecutorVerb;
'hover' satisfies ExecutorVerb;
'drag' satisfies ExecutorVerb;
'dragAt' satisfies ExecutorVerb;
'swipeAt' satisfies ExecutorVerb;
'upload' satisfies ExecutorVerb;
'back' satisfies ExecutorVerb;
// @ts-expect-error a verb is one of the action grammar's names
'fly' satisfies ExecutorVerb;
void (executorContext.actions.hoverAt(point) satisfies Promise<PointTapResult>);
void (executorContext.actions.check({ id: 'n1' }, true) satisfies Promise<void>);
void (executorContext.actions.drag({ id: 'n1' }, { id: 'n2' }) satisfies Promise<void>);
void (executorContext.actions.upload({ id: 'n1' }, ['fixtures/a.txt']) satisfies Promise<void>);
// @ts-expect-error a drag names two nodes
void executorContext.actions.drag({ id: 'n1' });
executorContext.attachTurns([{ index: 1, calls: ['tap({"target":"n19"})'], outcome: 'the form opened' } satisfies StepTurn]);
// @ts-expect-error attribute values must be text matches
asyncExpectation.toHaveAttribute('x', 42);
// A test id takes a RegExp, as the text queries do.
void (screen.getByTestId(/^total-/) satisfies Locator);
// @ts-expect-error a test id is a text match
screen.getByTestId(42);
// Set reads answer with lists and never wait; the list form of a text matcher takes strings and RegExps.
void (screen.getByTestId('todo').all() satisfies Promise<Locator[]>);
void (screen.getByTestId('todo').allTextContents() satisfies Promise<string[]>);
void (screen.getByTestId('todo').isHidden() satisfies Promise<boolean>);
void (screen.getByTestId('todo').isDisabled() satisfies Promise<boolean>);
void asyncExpectation.toBeAttached({ timeout: 1000 });
void asyncExpectation.not.toBeEmpty({ timeout: 1000 });
// @ts-expect-error toBeEmpty compares nothing, so it has no case to ignore
void asyncExpectation.toBeEmpty({ ignoreCase: true });
void asyncExpectation.toHaveText(['a', /b/], { timeout: 1000 });
void asyncExpectation.toContainText(['a', /b/]);
// @ts-expect-error a text list holds strings and RegExps only
void asyncExpectation.toHaveText(['a', 1]);
// @ts-expect-error only toHaveText and toContainText take a list; a value is one string
void asyncExpectation.toHaveValue(['a']);
void screen.getByRole('button').waitFor({ state: 'attached' });
void screen.getByRole('button').waitFor({ state: 'detached', timeout: 1000 });
// @ts-expect-error waitFor takes Playwright's four states
void screen.getByRole('button').waitFor({ state: 'gone' });
// Playwright's state flags and ignoreCase are taken where Playwright takes them, and nowhere else.
void asyncExpectation.toBeChecked({ checked: false });
void asyncExpectation.toBeVisible({ visible: false, timeout: 1000 });
void asyncExpectation.toBeInViewport({ ratio: 0 });
void asyncExpectation.toBeInViewport({ ratio: 0.5, timeout: 1000 });
void asyncExpectation.toContainText('error', { ignoreCase: true });
void asyncExpectation.toHaveAttribute('data-kind', 'error', { ignoreCase: true });
// @ts-expect-error toBeChecked has no indeterminate state
void asyncExpectation.toBeChecked({ indeterminate: true });
// @ts-expect-error toBeInViewport takes a numeric ratio
void asyncExpectation.toBeInViewport({ ratio: 'half' });
// @ts-expect-error toBeInViewport has no threshold option
void asyncExpectation.toBeInViewport({ threshold: 0.5 });
// @ts-expect-error a value is compared as it is, case included
void asyncExpectation.toHaveValue('a', { ignoreCase: true });
// @ts-expect-error presence has no case to ignore
void asyncExpectation.toHaveAttribute('data-kind', { ignoreCase: true });
// toHaveRole takes a timeout and nothing else; a role comes from the vocabulary, ARIA's img included.
void (asyncExpectation.not.toHaveRole('img', { timeout: 1000 }) satisfies Promise<void>);
// @ts-expect-error a Playwright role the vocabulary does not carry stays out of toHaveRole too
void asyncExpectation.toHaveRole('paragraph');
// @ts-expect-error a role is compared as a string, never as a pattern
void asyncExpectation.toHaveRole(/button/);
// @ts-expect-error a role has no case to ignore
void asyncExpectation.toHaveRole('button', { ignoreCase: true });
// toBeEditable takes Playwright's editable flag and a timeout.
void (asyncExpectation.not.toBeEditable({ editable: false, timeout: 1000 }) satisfies Promise<void>);
// @ts-expect-error the flag is a boolean
void asyncExpectation.toBeEditable({ editable: 'yes' });
// @ts-expect-error toBeEditable has no enabled flag; that is toBeEnabled's
void asyncExpectation.toBeEditable({ enabled: true });

void (screen.getByRole('row').filter({ hasNotText: 'Paid' }) satisfies Locator);
void (screen.getByRole('row').filter({ hasText: 'Invoice', hasNotText: /Paid/i }) satisfies Locator);
// @ts-expect-error negative text filters require text or a RegExp
void screen.getByRole('row').filter({ hasNotText: 42 });
void (screen.getByRole('row').filter({ hasNot: screen.getByRole('status') }) satisfies Locator);
void (screen.getByRole('row').filter({ hasText: 'Invoice', hasNot: screen.getByText('Paid') }) satisfies Locator);
// @ts-expect-error hasNot takes a locator, not text
void screen.getByRole('row').filter({ hasNot: 'Paid' });

// expect.poll carries every value matcher and no other, each resolving to void.
declare const pollMatcherNames: Exclude<keyof PollExpectation<string>, 'not'>;
declare const valueMatcherNames: Exclude<keyof ValueExpectation<string>, 'not' | 'resolves' | 'rejects'>;
pollMatcherNames satisfies typeof valueMatcherNames;
valueMatcherNames satisfies typeof pollMatcherNames;
void (expect.poll(() => 'x', { timeout: 15_000, intervals: [250], message: 'never settled' }).toBe('x') satisfies Promise<void>);
void (expect.poll(() => 'x', { interval: 250 }).toBe('x') satisfies Promise<void>);
void (expect.poll(async () => 1).not.toBeGreaterThan(1) satisfies Promise<void>);
void (expect.poll(() => 1, { intervals: [10, 50] as const }).toBe(1) satisfies Promise<void>);
const block = async () => 1;
void (expect(block, 'eventually').toPass({ intervals: [10, 50], timeout: 500 }) satisfies Promise<void>);
void (expect(block).not.toPass() satisfies Promise<void>);
void (expect.soft(block).toPass() satisfies Promise<void>);
void (expect.soft(block).not.toPass() satisfies Promise<void>);
// A kept failure resolves to nothing, through any number of `.not`.
void (expect.soft(block).not.resolves.not.toMatchSchema(z.string()) satisfies Promise<string | undefined>);
expect(block).toBe(block);
// @ts-expect-error A function is required for toPass.
void expect('x').toPass();
// @ts-expect-error Only the value matchers are available after expect.poll.
void expect.poll(() => 1).toPass();
// @ts-expect-error Set the message in expect(fn, message).
void expect(block).toPass({ message: 'retry' });
// @ts-expect-error The value overload is selected for a value of type any.
void expect(JSON.parse('{}')).toPass();
// @ts-expect-error the matcher is typed by what the read returns
void expect.poll(() => 'x').toBe(1);
// @ts-expect-error poll takes a read function, not the value itself
void expect.poll('x').toBe('x');
// @ts-expect-error the synchronous matchers take no options; a value that is still settling goes through expect.poll
expect('x').toBe('x', { timeout: 1000 });
// expect(screen) and expect(locator) compare screenshots; screen gets no locator matcher.
void (expect(screen).toHaveScreenshot('home.png') satisfies Promise<void>);
void (expect(screen).not.toHaveScreenshot({ maxDiffPixelRatio: 0.01, mask: [screen.getByTestId('clock')] }) satisfies Promise<void>);
void (expect(screen.getByRole('button')).toHaveScreenshot({ threshold: 0.1, maxDiffPixels: 10, maskColor: '#000000', timeout: 1000 }) satisfies Promise<void>);
void (expect.soft(screen).toHaveScreenshot() satisfies Promise<void>);
// The screen compares the whole page or a part of it; a locator compares its match's box only.
void (expect(screen).toHaveScreenshot('page', { fullPage: true, clip: { x: 0, y: 0, width: 200, height: 100 } }) satisfies Promise<void>);
// @ts-expect-error a locator's screenshot is its match's box, so it takes no fullPage
void expect(screen.getByRole('button')).toHaveScreenshot({ fullPage: true });
// @ts-expect-error a locator's screenshot is its match's box, so it takes no clip
void expect(screen.getByRole('button')).toHaveScreenshot({ clip: { x: 0, y: 0, width: 10, height: 10 } });
// @ts-expect-error a page screenshot option the cross-platform matcher does not take
void expect(screen).toHaveScreenshot({ animations: 'disabled' });
// @ts-expect-error masks are locators, not selectors
void expect(screen).toHaveScreenshot({ mask: ['#clock'] });
// @ts-expect-error screen is not a locator
void expect(screen).toBeVisible();
screen.getByRole('button', { name: 'Save', visible: true });
screen.getByRole('heading', { name: 'Dashboard', level: 1 });
// The vocabulary names composite widgets and structure, and takes ARIA's img as an alias of image.
screen.getByRole('img', { name: 'Logo' });
screen.getByRole('tablist', { name: 'Filter' }).getByRole('tab', { selected: true });
screen.getByRole('menu').getByRole('menuitemcheckbox', { checked: true });
screen.getByRole('progressbar');
screen.getByRole('toolbar').getByRole('spinbutton');
screen.getByRole('tree').getByRole('treeitem', { expanded: true });
screen.getByRole('grid').getByRole('rowgroup').getByRole('gridcell');
// @ts-expect-error the vocabulary is closed; a role outside it is a type error, not a runtime miss
screen.getByRole('carousel');
// @ts-expect-error a Playwright role the vocabulary does not carry stays out
screen.getByRole('generic');
// @ts-expect-error static text is `text` in a device or desktop tree, which getByText finds; it is not a role
screen.getByRole('text', 'Words');
// @ts-expect-error img is an alias getByRole accepts, never a Role an engine emits
'img' satisfies Role;
'image' satisfies Role;
'img' satisfies RoleAlias;
// A message names a value check; the synchronous matchers still take no options.
expect(1, 'why this holds').toBe(1);
expect(1, 'why this holds').not.toBeCloseTo(2, 0);
// The Jest-shaped matchers, each also on expect.poll through the derived type.
expect([1]).toHaveLength(1);
expect({ a: 1 }).toMatchObject({ a: expect.any(Number) });
expect({ a: { b: 1 } }).toHaveProperty('a.b');
expect({ a: { b: 1 } }).toHaveProperty(['a', 'b'], 1);
expect({ a: [1] }).toHaveProperty(['a', 0], expect.anything());
void (expect.poll(() => ({ a: 1 })).toHaveProperty('a') satisfies Promise<void>);
void (expect.poll(() => [1]).not.toHaveLength(2) satisfies Promise<void>);
// @ts-expect-error toMatchObject takes an object to match against
expect({ a: 1 }).toMatchObject(1);
// @ts-expect-error a property path is dotted text or a key array
expect({ a: 1 }).toHaveProperty({ a: 1 });
// The asymmetric matchers stand in for a value anywhere a structural matcher compares one.
expect(1).toEqual(expect.any(Number));
expect(1n).toEqual(expect.any(BigInt));
expect(Symbol('s')).toEqual(expect.any(Symbol));
expect(['a']).toContain(expect.stringContaining('a'));
expect(['a']).toEqual(expect.arrayContaining([expect.stringMatching(/a/)]));
expect({ a: 1 }).toEqual(expect.objectContaining({ a: expect.anything() }));
// @ts-expect-error expect.any takes a class or a primitive constructor, not a value
expect.any(1);
// @ts-expect-error expect.arrayContaining takes an array
expect.arrayContaining('a');
// @ts-expect-error expect.stringContaining takes text
expect.stringContaining(/a/);
// The unit-runner matchers: strict equality, containment, instances, thrown errors, and closeTo.
class TypedError extends Error {}
expect({ a: 1 }).toStrictEqual({ a: 1 });
expect([{ a: 1 }]).toContainEqual({ a: expect.closeTo(1, 5) });
expect(new TypedError()).toBeInstanceOf(Error);
expect(() => 1).toThrow();
expect(() => 1).not.toThrow('boom');
expect(() => 1).toThrow(/boom/);
expect(() => 1).toThrow(TypedError);
expect(() => 1).toThrow(new Error('boom'));
expect(() => 1).toThrow(expect.objectContaining({ code: 'E' }));
expect({ total: 0.3 }).toEqual({ total: expect.closeTo(0.3) });
// @ts-expect-error toBeInstanceOf takes a class, not an instance
expect(1).toBeInstanceOf(new TypedError());
// @ts-expect-error toThrow takes a string, a RegExp, a class, an error, or an asymmetric matcher
expect(() => 1).toThrow(1);
// @ts-expect-error expect.closeTo takes a number
expect.closeTo('1');
// resolves and rejects carry every value matcher, typed by what the promise settles with, each a promise.
void (expect(Promise.resolve(1)).resolves.toBe(1) satisfies Promise<void>);
void (expect(Promise.resolve(1)).resolves.not.toBeGreaterThan(1) satisfies Promise<void>);
void (expect(Promise.resolve(1)).not.resolves.toBe(2) satisfies Promise<void>);
void (expect(Promise.reject(new Error('boom'))).rejects.toThrow('boom') satisfies Promise<void>);
void (expect(Promise.reject(new Error('boom'))).rejects.not.toBeInstanceOf(TypedError) satisfies Promise<void>);
void (expect(Promise.resolve([1])).resolves.toMatchSchema(z.array(z.number())) satisfies Promise<number[]>);
void (expect.soft(Promise.resolve([1])).resolves.toMatchSchema(z.array(z.number())) satisfies Promise<number[] | undefined>);
void (expect(Promise.resolve(1), 'the total').resolves.toBeCloseTo(1) satisfies Promise<void>);
declare const promisedMatcherNames: Exclude<keyof ValueExpectation<Promise<string>>['resolves'], 'not'>;
promisedMatcherNames satisfies typeof valueMatcherNames;
valueMatcherNames satisfies typeof promisedMatcherNames;
// @ts-expect-error the matcher is typed by what the promise resolves with
void expect(Promise.resolve('x')).resolves.toBe(1);
// @ts-expect-error toPass retries a function; it is not a matcher on a settled promise
void expect(Promise.resolve(block)).resolves.toPass();
// expect.soft has the expect call's three shapes and no poll of its own.
expect.soft(1, 'why this holds').toBe(1);
void (expect.soft(screen.getByRole('button')).toBeVisible() satisfies Promise<void>);
// A message names a locator check too, on every locator matcher and through .not and soft.
void (expect(screen.getByRole('button'), 'the cart is empty').toBeVisible() satisfies Promise<void>);
void (expect(screen.getByRole('button'), 'the cart is empty').not.toHaveText('Checkout') satisfies Promise<void>);
void (expect.soft(screen.getByRole('button'), 'the cart is empty').toBeHidden() satisfies Promise<void>);
void (expect(screen, 'the page settled').toHaveScreenshot() satisfies Promise<void>);
void (expect.soft(screen, 'the page settled').not.toHaveScreenshot('before') satisfies Promise<void>);
// @ts-expect-error a locator check's message is text
void expect(screen.getByRole('button'), 1);
// @ts-expect-error soft is the call, not the whole entry
expect.soft.poll(() => 1);
// @ts-expect-error soft has no statics either
expect.soft.any(Number);
// Inside a body, skip takes a condition and a reason, or a reason alone; registration keeps its title and body.
test.skip(true, 'not today');
test.skip('not today');
test.skip('later', async () => {});
// skipIf and runIf take any condition and return test's two registration forms, typed with the test's fixtures.
test.skipIf(process.platform === 'win32')('file watcher', async () => {}) satisfies ReturnType<typeof test>;
test.runIf(process.env['CI'])('inotify', { tags: ['@fs'], skip: 'reason' }, async () => {}) satisfies ReturnType<typeof test>;
void (test.skipIf(1) satisfies TestRegistrar);
test.extend<{ x: number }>().skipIf(true)('uses x', async ({ x }) => { x satisfies number; });
test.extend<{ x: number }>().runIf(true)('uses x', async ({ x }) => { x satisfies number; });
test.extend<{}, { w: number }>().skipIf(true)('uses a worker fixture', async ({ w }) => { w satisfies number; });
// @ts-expect-error the registrar registers a test and has no modifiers
test.skipIf(true).skip('x', async () => {});
// @ts-expect-error the registrar registers a test and has no modifiers
test.runIf(true).only('x', async () => {});
// @ts-expect-error x is a number, not a string
test.extend<{ x: number }>().runIf(true)('uses x', async ({ x }) => { x satisfies string; });
// @ts-expect-error the registrar needs a body
test.skipIf(true)('no body');
// @ts-expect-error the registrar takes test options, not describe options
test.runIf(true)('serial', { serial: true }, async () => {});
// @ts-expect-error parallel is a describe option, not a test option
test('parallel', { parallel: true }, async () => {});
test.describe('parallel', { parallel: true }, () => {});
test.describe.configure({ parallel: true });
test.extend<{ x: number }>().describe.configure({ parallel: false });
// @ts-expect-error configure takes parallel, not the mode other runners take
test.describe.configure({ mode: 'parallel' });
// @ts-expect-error requires was removed; platforms scopes a test to targets
test('scoped', { requires: ['browser'] }, async () => {});
test('scoped', { platforms: ['web'] }, async () => {});
test('scoped to named targets', { targets: ['chromium'] }, async () => {});
test.describe('scoped to named targets', { targets: ['chromium'] }, () => {});
test.setup('scoped setup', { sessions: ['member'], targets: ['chromium'] }, async () => {});
// @ts-expect-error targets is a list of target names
test('scoped', { targets: 'chromium' }, async () => {});
// @ts-expect-error the registrar registers a test, it is not test.skip
test.skipIf(true)(true, 'reason');
// A condition of any non-Promise type passes, an unknown one included; a Promise must be awaited first.
declare const anyCondition: unknown;
declare const isFeatureOn: () => Promise<boolean>;
void test.skipIf(anyCondition);
void test.runIf(undefined as string | undefined);
// @ts-expect-error a Promise condition is always truthy; await it first
void test.skipIf(isFeatureOn());
// @ts-expect-error a Promise condition is always truthy; await it first
void test.runIf(Promise.resolve(true));
// @ts-expect-error a union with a Promise could still be a Promise
void test.runIf(isFeatureOn() as Promise<boolean> | boolean);
// fixme takes exactly skip's shapes: a registration returns a TestCase, a call inside a body returns nothing.
test.fixme('not yet', async () => {}) satisfies ReturnType<typeof test>;
test.todo('not yet') satisfies ReturnType<typeof test>;
// @ts-expect-error todo takes a title only, with no body
test.todo('not yet', async () => {});
void (test.fixme(true, 'flaky on webkit') satisfies void);
void (test.fixme('flaky on webkit') satisfies void);
void (test.fixme() satisfies void);
test.extend<{ x: number }>().fixme('uses x', async ({ x }) => { x satisfies number; });
test.extend<{}, { db: number }>().fixme('uses a worker fixture', async ({ db }) => { db satisfies number; });
// @ts-expect-error fixme takes no test options
test.fixme('not yet', { tags: ['@fs'] }, async () => {});
// @ts-expect-error the condition is a boolean; a truthy value must be converted first
test.fixme(process.env['CI'], 'not on CI');
// @ts-expect-error a reason is text, not a body
test.fixme(true, async () => {});
// @ts-expect-error a fixme registration is not a void call
void (test.fixme('not yet', async () => {}) satisfies void);
// @ts-expect-error a group cannot be fixme; mark each test
test.describe.fixme('later', () => {});
// each spreads an array row before the fixtures and passes any other row whole; for never spreads. Both register one test per row.
test.each([{ user: 'Ada' }])('signs in as $user', async ({ user }, { app }) => { user satisfies string; void app; }) satisfies readonly ReturnType<typeof test>[];
test.each([[1, 'one']])('%i is %s', async (n, word, { platform }) => { n satisfies number; word satisfies string; platform satisfies string; });
test.each(['a', 'b'])('letter %s', { tags: ['@each'] }, async (letter, { app }) => { letter satisfies string; void app; });
test.for([[1, 'one']])('%i is %s', async ([n, word], { app }) => { n satisfies number; word satisfies string; void app; });
test.extend<{ x: number }>().each([1])('x %s', async (row, { x }) => { row satisfies number; x satisfies number; });
test.extend<{ x: number }>().for([{ id: 'a' }])('x $id', async ({ id }, { x }) => { id satisfies string; x satisfies number; });
void (test.each([1]) satisfies EachRegistrar<[number, TestFixtures]>);
test.each([[1, 'one']] as const)('%i is %s', async (n, word, { app }) => { n satisfies 1; word satisfies 'one'; void app; });
declare const pairs: ReadonlyArray<readonly [number, string]>;
test.each(pairs)('%i is %s', async (n, word, { app }) => { n satisfies number; word satisfies string; void app; });
test.for(pairs)('%i is %s', async ([n, word], { app }) => { n satisfies number; word satisfies string; void app; });
// A table that mixes array and non-array rows is never spread, as at run time.
declare const mixed: ReadonlyArray<readonly [number, string] | { user: string }>;
test.each(mixed)('row %#', async (row, { app }) => { row satisfies readonly [number, string] | { user: string }; void app; });
// An unknown row may be spread or not at run time, so test.for, which never spreads, is the way to take the fixtures.
declare const loose: unknown[];
test.for(loose)('row %#', async (row, { app }) => { row satisfies unknown; void app; });
// @ts-expect-error an unknown row may be spread, so the second argument is not known to be the fixtures
test.each(loose)('row %#', async (_row, { app }) => { void app; });
// @ts-expect-error rows are an array
test.each('ab');
// @ts-expect-error the registrar registers tests and has no modifiers
test.each([1]).skip('x %s', async () => {});
// @ts-expect-error the registrar needs a body
test.for([1])('no body');
// @ts-expect-error an array row is spread, so the second argument is its second item, not the fixtures
test.each([[1, 'one']])('%i', async (_n, { app }) => { void app; });
// @ts-expect-error test.for passes the row whole, not spread
test.for([[1, 'one']])('%i', async (n: number) => { void n; });
// fail takes the same three shapes and returns nothing inside a body; a group takes it as an option or describe.fail, setup never.
test.fail(true, 'known gap');
test.fail('known gap');
test.setTimeout(60_000);
// @ts-expect-error the timeout is a number of milliseconds
test.setTimeout('60s');
// slow takes the runtime shapes of skip and fail, and no registration form.
void (test.slow() satisfies void);
test.slow(true, 'imports a large file');
test.slow('imports a large file');
// @ts-expect-error there is no test.slow(title, fn); call test.slow() in the body
test.slow('slow', async () => {});
// @ts-expect-error the condition is a boolean
test.slow(1);
// step resolves to what its body returns, sync or async.
void (test.step('Log in', async () => 7) satisfies Promise<number>);
void (test.step('Read the title', () => 'Home') satisfies Promise<string>);
// @ts-expect-error a step needs a body
void test.step('Log in');
// @ts-expect-error the title is a string
void test.step(1, async () => {});
test.fail('gap', async () => {}) satisfies ReturnType<typeof test>;
void (test.fail(false) satisfies void);
test('gap', { fail: 'known gap' }, async () => {});
test.describe('gaps', { fail: 'legacy checkout' }, () => {});
void (test.describe.fail('gaps', () => {}) satisfies void);
describe.fail('gaps', { tags: ['legacy'] }, () => {});
// @ts-expect-error describe.fail is already marked; a reason goes in describe's fail option
describe.fail('gaps', { fail: 'legacy checkout' }, () => {});
// @ts-expect-error describe.fail registration must be synchronous
test.describe.fail('asynchronous', async () => {});
// A group is focused by describe.only or the only option; describe.only takes no only of its own.
void (test.describe.only('checkout', () => {}) satisfies void);
describe.only('checkout', { tags: ['smoke'] }, () => {});
test.describe('checkout', { only: true }, () => {});
// @ts-expect-error describe.only is already focused
describe.only('checkout', { only: true }, () => {});
// @ts-expect-error describe.only registration must be synchronous
test.describe.only('asynchronous', async () => {});
// @ts-expect-error only is true or false, never a reason
test.describe('checkout', { only: 'debugging' }, () => {});

type SwipeAction = Extract<import('../../src/engine/index.ts').LocatorAction, { kind: 'swipe' }>;
({ kind: 'swipe', direction: 'down' }) satisfies SwipeAction;
({ kind: 'swipe', direction: 'down', continuation: true }) satisfies SwipeAction;
// @ts-expect-error Only a repeat swipe carries the hint.
({ kind: 'swipe', direction: 'down', continuation: false }) satisfies SwipeAction;

declare const payloadUploadAction: Extract<import('../../src/engine/index.ts').LocatorAction, { kind: 'setInputFilePayloads' }>;
payloadUploadAction.files[0]!.buffer satisfies Uint8Array;
// Existing engines can keep reading paths after narrowing the original action kind.
declare const pathUploadAction: Extract<import('../../src/engine/index.ts').LocatorAction, { kind: 'setInputFiles' }>;
pathUploadAction.paths satisfies readonly string[];
void screen.getByLabel('Receipt').setInputFiles({ name: 'receipt.txt', mimeType: 'text/plain', buffer: Buffer.from('receipt') });
void screen.getByLabel('Receipt').setInputFiles([{ name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) }]);
void screen.getByLabel('Receipt').setInputFiles(['fixtures/receipt.txt']);
void screen.getByLabel('Receipt').setInputFiles([]);
// @ts-expect-error file payloads require bytes, not an encoded string
void screen.getByLabel('Receipt').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: 'data' });
// @ts-expect-error a payload requires its MIME type
void screen.getByLabel('Receipt').setInputFiles({ name: 'a.txt', buffer: Buffer.alloc(0) });
// @ts-expect-error paths and payloads cannot be mixed in one array
void screen.getByLabel('Receipt').setInputFiles(['a.txt', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) }]);
void screen.getByLabel('Plan').selectOption({ value: 'pro' });
// @ts-expect-error one of label, value, or index, never two
void screen.getByLabel('Plan').selectOption({ value: 'pro', index: 1 });
// @ts-expect-error role queries never match hidden nodes; visible is the one visibility knob
screen.getByRole('button', { hidden: true });

// A locator's screenshot is a file path under a label, as app.screenshot's is.
void (screen.getByTestId('summary').screenshot('summary') satisfies Promise<string>);
// @ts-expect-error the file goes with the attempt's artifacts; there is no path option.
void screen.getByTestId('summary').screenshot({ path: 'summary.png' });
// app.screenshot takes the whole page or a clip, with a label or without one.
void (appFixture.screenshot('home', { fullPage: true }) satisfies Promise<string>);
void (appFixture.screenshot({ clip: { x: 0, y: 0, width: 320, height: 200 } }) satisfies Promise<string>);
// @ts-expect-error the file goes with the attempt's artifacts; there is no path option.
void appFixture.screenshot({ path: 'home.png' });
// @ts-expect-error a clip is a rectangle in CSS pixels
void appFixture.screenshot({ clip: { x: 0, y: 0 } });

// app.screenshot takes annotations beside its label: each one a Locator and the text drawn with it.
declare const screenshotOptions: AppScreenshotOptions;
declare const screenshotAnnotations: readonly ScreenshotAnnotation[];
void (appFixture.screenshot('checkout', screenshotOptions) satisfies Promise<string>);
void (appFixture.screenshot('checkout', { annotations: screenshotAnnotations }) satisfies Promise<string>);
void (
  appFixture.screenshot('checkout', {
    annotations: [{ target: screen.getByRole('button', 'Place order'), label: '提交订单' }],
  }) satisfies Promise<string>
);
// @ts-expect-error an annotation needs the label drawn beside its target
void appFixture.screenshot('checkout', { annotations: [{ target: screen.getByRole('button', 'Place order') }] });
// @ts-expect-error the label is text, not a number
void appFixture.screenshot('checkout', { annotations: [{ target: screen.getByRole('button', 'Place order'), label: 1 }] });
// @ts-expect-error a target is a Locator, not a selector string
void appFixture.screenshot('checkout', { annotations: [{ target: '#place-order', label: '提交订单' }] });
// @ts-expect-error annotations are an array of annotation objects
void appFixture.screenshot('checkout', { annotations: '提交订单' });

// Coordinate input: a viewport point on screen, a node-relative one on a locator.
declare const point: import('../../src/index.ts').Point;
void (executorContext.actions.tapAt(point) satisfies Promise<PointTapResult>);
void (executorContext.actions.hitTest(point) satisfies Promise<PointHit>);
void (executorContext.actions.dragAt(point, point) satisfies Promise<PointDragResult>);
void (executorContext.actions.swipeAt(point, point) satisfies Promise<PointDragResult>);
// @ts-expect-error a point drag names both ends
void executorContext.actions.dragAt(point);
void screen.tapAt(point, { timeout: 1_000 });
void (screen.doubleTapAt(point, { timeout: 1_000 }) satisfies Promise<void>);
// @ts-expect-error a point has both coordinates.
void screen.doubleTapAt({ x: 1 });
// @ts-expect-error viewport double-taps accept action timeout, not locator modifiers.
void screen.doubleTapAt(point, { modifiers: ['Shift'] });
void screen.swipe({ direction: 'up', momentum: 'fast' });
void screen.swipe({ from: point, to: point });
void screen.swipe({ from: point, to: point, duration: 300 });
void screen.getByRole('image').tap({ position: point, timeout: 1_000 });
const rangeKeys: readonly KeyModifier[] = ['Shift', 'ControlOrMeta'];
void screen.getByRole('row').click({ modifiers: rangeKeys });
void screen.getByRole('row').secondaryTap({ modifiers: ['Alt'] });
void screen.getByRole('row').dblclick({ modifiers: ['Shift'], timeout: 1_000 });
// @ts-expect-error modifiers are the key grammar's modifier names
void screen.getByRole('row').doubleTap({ modifiers: ['Hyper'] });
void screen.getByRole('image').click({ position: point });
void screen.getByRole('button').tap({ count: 3, timeout: 1_000 });
void screen.getByRole('button').click({ count: 3, modifiers: ['Shift'] });
// @ts-expect-error a tap count is a number
void screen.getByRole('button').tap({ count: '3' });
// @ts-expect-error a double tap is two taps already; count rides tap and click only
void screen.getByRole('button').doubleTap({ count: 3 });
declare const multiTapAction: Extract<import('../../src/engine/index.ts').LocatorAction, { kind: 'multiTap' }>;
void (multiTapAction.count satisfies number);
void (multiTapAction.modifiers satisfies readonly KeyModifier[] | undefined);
void screen.scrollTo('bottom');
void screen.getByTestId('feed').scrollTo('left', { timeout: 1_000 });
// @ts-expect-error scrollTo takes an edge, not a position: positions are web-only, through browser.evaluate.
void screen.scrollTo({ x: 0, y: 500 });
// @ts-expect-error an edge is top, bottom, left, or right; corners are two calls.
void screen.scrollTo('bottomRight');
declare const scrollToAction: Extract<import('../../src/engine/index.ts').LocatorAction, { kind: 'scrollTo' }>;
void (scrollToAction.edge satisfies import('../../src/index.ts').ScrollEdge);
// @ts-expect-error a point has both coordinates.
void screen.tapAt({ x: 1 });
// @ts-expect-error a path swipe names both ends.
void screen.swipe({ from: point });
// @ts-expect-error a swipe is a direction or a path, never both.
void screen.swipe({ direction: 'up', to: point });
// Viewport points also take percentages of the viewport, mixed with pixels; a Point is a ScreenPoint.
void screen.tapAt({ x: '50%', y: '50%' });
void screen.doubleTapAt({ x: '12.5%', y: 40 }, { timeout: 1_000 });
void screen.swipe({ from: { x: '50%', y: '90%' }, to: { x: '50%', y: '10%' }, duration: 300 });
void screen.getByRole('list').tapAt({ x: '50%', y: 0 });
const screenPoint: import('../../src/index.ts').ScreenPoint = point;
void screen.tapAt(screenPoint);
// @ts-expect-error a percentage carries its % sign.
void screen.tapAt({ x: '50', y: 1 });
// @ts-expect-error a position is relative to the node, so it stays in pixels.
void screen.getByRole('image').tap({ position: { x: '50%', y: 0 } });
// @ts-expect-error the executor's point verbs aim at screenshot pixels, never percentages.
void executorContext.actions.tapAt({ x: '50%', y: 0 });
// @ts-expect-error a locator swipe is directional; the path form is screen.swipe.
void screen.getByRole('image').swipe({ from: point, to: point });
// @ts-expect-error a directional swipe takes no duration.
void screen.swipe({ direction: 'up', duration: 300 });
// @ts-expect-error a surface without a url has no base URL; a test must handle undefined
const appOrigin: string = appFixture.baseUrl;
void appOrigin;
// @ts-expect-error the base URL is the runner's to resolve, never a test's to set
appFixture.baseUrl = 'http://127.0.0.1:3000/';

const actResult = await agent.act('open billing', { params: { plan: 'pro' }, timeout: 10_000 });
await agent.act('open billing', { onBeforeAction: async event => {
  event.index satisfies number;
  event.source satisfies 'model' | 'replay';
  // @ts-expect-error before dispatch has no committed summary
  event.summary;
  // @ts-expect-error no engine target or geometry is exposed
  event.target;
} });
await agent.act('tap and drag the pin', { onAction: event => {
  // @ts-expect-error details exist only once `action` is narrowed
  event.point;
  if (event.action === 'tapAt' || event.action === 'hoverAt') event.point satisfies { readonly x: number; readonly y: number };
  if (event.action === 'dragAt' || event.action === 'swipeAt') {
    event.from satisfies { readonly x: number; readonly y: number };
    event.to satisfies { readonly x: number; readonly y: number };
    // @ts-expect-error hook coordinates are read-only
    event.from.x = 1;
  }
  if (event.action === 'tap') {
    // @ts-expect-error node-ID actions carry no coordinates
    event.point;
  }
  if (event.action.startsWith('tool:')) event.summary satisfies string;
  // @ts-expect-error action names are the committed actions'
  if (event.action === 'tap_at') return;
} });
({ point: { x: 1, y: 2 } }) satisfies ActionDetails['tapAt'];
'tapAt' satisfies ActionName;
'tool:seed' satisfies ActionEvent['action'];
// @ts-expect-error the observer is a function
await agent.act('open billing', { onBeforeAction: true });
// @ts-expect-error assertions have no before-action observer
await agent.assert('ready', { onBeforeAction: () => undefined });
actResult.summary satisfies string;
actResult.modelCalls satisfies number;
// @ts-expect-error act returns no data; extract does
actResult.data;
// @ts-expect-error params travel inside the options bag
await agent.act('open billing', { plan: 'pro' }, {});
// @ts-expect-error act takes no schema; structured output is extract({ schema })
await agent.act('read total', { schema: z.object({ total: z.number() }) });
// @ts-expect-error act takes no vision; the model asks for a screenshot itself
await agent.act('open billing', { vision: true });
// @ts-expect-error act takes no vision; the model asks for a screenshot itself
await agent.act('pick the red pin', { vision: 'only' });
await agent.assert('the chart trends upward', { vision: true });
await agent.assert('the form is not covered', { vision: 'only' });
// @ts-expect-error a judgment's vision is a closed set: true, false, or 'only'
await agent.assert('the chart trends upward', { vision: 'always' });
await agent.waitFor('the page settles', { interval: 500, maxModelCalls: 3 });
await agent.assert('the table lists {name}', { params: { name: unique('acme'), owner: credentials.user('admin').password } });
await agent.waitFor('the table lists {name}', { params: { name: unique('acme') } });
// @ts-expect-error the wait interval is `interval`, in milliseconds
await agent.waitFor('the page settles', { intervalMs: 500 });
// @ts-expect-error extract has a fixed budget: one extraction plus one repair round
await agent.extract('read total', { schema: z.object({ total: z.number() }), maxModelCalls: 1 });

test.describe('synchronous', () => {});
// @ts-expect-error describe registration must be synchronous
test.describe('asynchronous', async () => {});

// A pin names one configured agent, or lists several to run the test once per agent.
test.describe('as one persona', { agent: 'buyer' }, () => {});
test.describe('as each persona', { agent: ['buyer', 'admin'] }, () => {});
test('as each persona', { agent: ['buyer', 'admin'] }, async () => {});
// @ts-expect-error a setup test runs once per target, so it pins at most one agent
test.setup('sign in', { sessions: ['buyer'], agent: ['buyer', 'admin'] }, async () => {});
declare const condition: boolean;
// @ts-expect-error a conditionally async describe is still asynchronous
test.describe('conditionally asynchronous', () => condition ? undefined : Promise.resolve());

// test.extend defines fixtures with setup and teardown; the body and the hooks see them typed.
interface Workspace {
  readonly id: string;
  cleanup(): Promise<void>;
}
declare const createWorkspace: () => Promise<Workspace>;
const withWorkspace = test.extend<{ workspace: Workspace }>({
  workspace: async ({ app }, use) => {
    await app.open();
    const workspace = await createWorkspace();
    await use(workspace);
    await workspace.cleanup();
  },
});
withWorkspace('renames it', async ({ workspace, app }) => {
  workspace.id satisfies string;
  await app.open();
});
withWorkspace.beforeEach(async ({ workspace }) => {
  workspace.id satisfies string;
});
// A fixture names the fixtures it needs: the ones of the test it extends, and the ones declared beside it, in any order.
withWorkspace.extend<{ member: string }>({
  member: async ({ workspace }, use) => {
    await use(workspace.id);
  },
});
test.extend<{ member: number; owner: string }, { tenant: string }>({
  member: async ({ owner, tenant, app }, use) => {
    void app;
    await use(owner.length + tenant.length);
  },
  owner: async ({}, use) => {
    await use('owner');
  },
  tenant: [async ({ platform }, use) => { await use(platform); }, { scope: 'worker' }],
});
test.extend<{ owner: string; member: string }>({
  owner: async ({}, use) => {
    await use('owner');
  },
  // @ts-expect-error a definition sees only the fixtures that exist: the base's and its siblings'
  member: async ({ nobody }, use) => {
    await use(String(nobody));
  },
});
// @ts-expect-error a built-in fixture is not a new fixture: it cannot be declared with another type
test.extend<{ agent: string }>({ agent: async ({}, use) => { await use('x'); } });
// @ts-expect-error the value handed to use() has the declared fixture type
test.extend<{ count: number }>({ count: async ({}, use) => { await use('one'); } });

// The context fixture: the test's own client of the app, and the saved sessions a test starts more contexts from.
test('uses its context', { session: 'author', sessions: ['reviewer'] }, async ({ context }) => {
  context.name satisfies string;
  context.target satisfies string;
  context.app satisfies App;
  context.screen satisfies Screen;
  context.agent satisfies Agent;
  const reviewer = await context.create({ name: 'reviewer', session: 'reviewer' });
  reviewer satisfies TestContext;
  // @ts-expect-error only a launched context exposes storage
  void reviewer.storage;
  // @ts-expect-error the runner requires a name
  await context.create();
  await context.create({ name: 'guest', storage: new Blob(), signal: AbortSignal.timeout(5_000) });
  await reviewer.close();
  // @ts-expect-error a context needs a name
  await context.create({ session: 'reviewer' });
  // @ts-expect-error screens come from an engine with tabs or windows, not from the base context
  await context.screens();
});
test.describe('reviews', { sessions: ['reviewer'] }, () => {});
// @ts-expect-error sessions lists session names
test('lists one session', { sessions: 'reviewer' }, async () => {});
// @ts-expect-error context is a built-in fixture: it cannot be declared with another type
test.extend<{ context: string }>({ context: async ({}, use) => { await use('x'); } });
// The zero-argument form still types an engine's contributed fixtures without defining them.
test.extend<{ device: unknown }>()('types a device', async ({ device }) => { device satisfies unknown; });

// A worker fixture is [fn, { scope: 'worker' }], typed by the second argument, and sees worker fixtures only.
interface Database {
  seed(): Promise<void>;
}
declare const startDatabase: () => Promise<Database>;
const withDatabase = withWorkspace.extend<{}, { database: Database }>({
  database: [
    async ({ platform }, use) => {
      platform satisfies string;
      await use(await startDatabase());
    },
    { scope: 'worker' },
  ],
});
withDatabase('reads both scopes', async ({ database, workspace }) => {
  await database.seed();
  workspace.id satisfies string;
});
// Suite hooks see worker fixtures: the database, not the workspace or the screen.
withDatabase.beforeAll(async ({ database, platform }) => {
  await database.seed();
  platform satisfies string;
});
// @ts-expect-error a suite hook does not see a test fixture
withDatabase.afterAll(({ workspace }) => void workspace);
// @ts-expect-error a suite hook does not see the built-in test fixtures
withDatabase.beforeAll(({ screen: hookScreen }) => void hookScreen);
withDatabase.beforeEach(async ({ database, workspace }) => {
  await database.seed();
  workspace.id satisfies string;
});
withWorkspace.extend<{}, { cache: string }>({
  // @ts-expect-error a worker fixture cannot depend on a test fixture
  cache: [async ({ workspace }, use) => { await use(workspace.id); }, { scope: 'worker' }],
});
// @ts-expect-error a worker fixture needs its scope
withWorkspace.extend<{}, { cache: string }>({ cache: async ({}, use) => { await use('c'); } });
withWorkspace.extend<{}, { cache: string; region: string }>({
  // A worker fixture sees the worker fixtures declared beside it.
  cache: [async ({ region }, use) => { await use(region); }, { scope: 'worker' }],
  region: [async ({}, use) => { await use('eu'); }, { scope: 'worker' }],
});
// Without type arguments the test fixtures are inferred from the definitions.
test.extend({ count: async ({}, use: (value: number) => Promise<void>) => { await use(1); } })('infers', async ({ count }) => {
  count satisfies number;
});
// A test fixture may say its scope too.
test.extend<{ page: string }>({ page: [async ({}, use) => { await use('p'); }, { scope: 'test' }] });
// auto: true sets a fixture up whether or not anything names it, in either scope.
test.extend<{ watch: undefined }, { install: undefined }>({
  watch: [async ({ app }, use) => { void app; await use(undefined); }, { auto: true }],
  install: [async ({ platform }, use) => { void platform; await use(undefined); }, { scope: 'worker', auto: true }],
});
test.extend<{ watch: undefined }>({ watch: [async ({}, use) => { await use(undefined); }, { scope: 'test', auto: false }] });
// @ts-expect-error auto is a boolean
test.extend<{ watch: undefined }>({ watch: [async ({}, use) => { await use(undefined); }, { auto: 'yes' }] });
// @ts-expect-error auto does not make a worker fixture: it still needs its scope
test.extend<{}, { install: undefined }>({ install: [async ({}, use) => { await use(undefined); }, { auto: true }] });
// A worker fixture of the project's own (a device) reaches the suite hooks through the second type argument.
const deviceTest = test.extend<{}, { device: { reset(): Promise<void> } }>();
deviceTest.beforeAll(async ({ device }) => {
  await device.reset();
});
// @ts-expect-error a suite hook opens no engine handle: app is a test fixture
deviceTest.beforeAll(async ({ app }) => { await app.open(); });

// A fixture named like a built-in extends it: its own name is the built-in, and it keeps the built-in's type. Its scope is the one it declares, else test.
test.extend({ app: async ({ app, screen: s }, use) => { void s; await app.open('/'); await use(app); } })('opens first', async ({ app }) => {
  await app.open('/next');
});
test.extend({ screen: [async ({ screen: s }, use) => { await use(s); }, { scope: 'test' }] });
// @ts-expect-error an override hands over the built-in's type
test.extend({ app: async ({}, use) => { await use('not an app'); } });
// @ts-expect-error app is a test fixture on this test: its override cannot be a worker fixture
test.extend({ app: [async ({ app }, use) => { await use(app); }, { scope: 'worker' }] });
// The override of a worker fixture is a test fixture unless it declares scope 'worker', so it sees test fixtures.
test.extend({ platform: async ({ platform, app }, use) => { void app; await use(platform.toUpperCase()); } });
// @ts-expect-error a worker-scoped override does not see test fixtures
test.extend({ platform: [async ({ platform, app }, use) => { void app; await use(platform); }, { scope: 'worker' }] });
// A worker-scoped override of a worker fixture reaches the suite hooks.
deviceTest.extend({ device: [async ({ device }, use) => { await device.reset(); await use(device); }, { scope: 'worker' }] }).beforeAll(async ({ device }) => {
  await device.reset();
});
const testScopedDevice = deviceTest.extend({ device: async ({ device, agent: testAgent }, use) => { void testAgent; await use(device); } });
testScopedDevice('resets the device', async ({ device }) => { await device.reset(); });
// @ts-expect-error a test-scoped override doesn't reach the suite hooks
testScopedDevice.beforeAll(async ({ device }) => { await device.reset(); });
// With type arguments for new fixtures, an override sits beside them and sees them.
test.extend<{ draft: string }>({
  draft: async ({ app }, use) => { void app; await use('draft'); },
  app: async ({ app, draft }, use) => { await app.open(`/${draft}`); await use(app); },
});
// A fixture of an earlier extend is extended the same way.
withWorkspace.extend({ workspace: async ({ workspace }, use) => { await use(workspace); } });

// With the config type as the third argument, each target's context has the
// members its engine's extend() adds. A member only other targets have is
// missing until a platform check.
interface Pane { goto(url: string): Promise<void> }
interface Handset { closeApp(): Promise<void> }
declare function createPane(): Pane;
declare function createHandset(): Handset;
const paneEngine = defineEngine({
  name: 'pane', version: '1.0.0', platform: 'web',
  start: startExtending(() => ({ context: createPane() })),
});
const handsetEngine = defineEngine({
  name: 'handset', version: '1.0.0', platform: 'ios',
  start: startExtending(() => ({ context: createHandset() })),
});
const mixedConfig = { targets: [{ engine: paneEngine }, { engine: handsetEngine }] } satisfies E2EConfig;
const configTest = test.extend<{}, {}, typeof mixedConfig>();
configTest('narrows on the platform', async ({ app, platform, context }) => {
  await app.open('/');
  if (platform === 'web') {
    await context.goto('/');
    return;
  }
  await context.closeApp();
});
configTest('narrows on the member', async ({ context }) => {
  if (context.platform === 'ios') await context.closeApp();
});
configTest('narrows on context.platform', async ({ context }) => {
  if (context.platform === 'ios') {
    await context.closeApp();
    return;
  }
  context.platform satisfies 'web';
  await context.goto('/');
});
// Each target's context carries its engine's metadata.
interface PaneMetadata { readonly browser: string; readonly version: string }
// A deprecated fixture the engine keeps (browser, device, electron, desktop) is a test fixture of its name; the members are flat on context.
const browserEngine = defineEngine({
  name: 'browser', version: '1.0.0', platform: 'web',
  start: startExtending(() => ({ context: createPane(), metadata: { browser: 'toy', version: '1' } as PaneMetadata, aliases: { browser: createPane() } })),
});
const browserConfig = { targets: [{ engine: browserEngine }] } satisfies E2EConfig;
const browserTest = test.extend<{}, {}, typeof browserConfig>();
browserTest('reads the alias as a fixture', async ({ browser, context }) => {
  void (browser satisfies Pane);
  void (browser.goto === context.goto);
  void (context.metadata.version satisfies string);
  // @ts-expect-error the alias is a top-level fixture only
  void context.browser;
});
// @ts-expect-error a member is the context's alone
browserTest('reads a member as a fixture', async ({ goto }) => { await goto('/'); });
// On a config with targets of several engines, each alias is undefined on the other targets, so a test destructures every one.
const deviceEngine = defineEngine({
  name: 'device', version: '1.0.0', platform: 'ios',
  start: startExtending(() => ({ context: { closeApp: async () => {} }, aliases: { device: { closeApp: async () => {} } } })),
});
const aliasesConfig = { targets: [{ engine: browserEngine }, { engine: deviceEngine }] } satisfies E2EConfig;
test.extend<{}, {}, typeof aliasesConfig>()('reads every alias', async ({ browser, device }) => {
  void (browser satisfies Pane | undefined);
  await device?.closeApp();
  // @ts-expect-error an alias another target keeps may be undefined on this one
  void (browser satisfies Pane);
});
// @ts-expect-error an alias is a test fixture, which never reaches a suite hook
browserTest.beforeAll(async ({ browser }) => { void browser; });
// Every target's context keeps the core members.
configTest('reads the core context', async ({ context }) => { void (context.screen satisfies Screen); });
// @ts-expect-error handset is missing on the web target
configTest('reads a member without a check', async ({ context }) => { await context.closeApp(); });
// @ts-expect-error the config has no Android target
configTest('compares a platform no target has', async ({ platform }) => { void (platform === 'android'); });
configTest.beforeAll(async ({ platform }) => { platform satisfies 'web' | 'ios'; });
// @ts-expect-error a context is the test's: engine members never reach a suite hook
configTest.beforeAll(async ({ context }) => { void context; });
// The context is narrowed by a platform check inside a definition in the same extend call.
test.extend<{ start: () => Promise<void> }, {}, typeof mixedConfig>({
  start: async ({ platform, context }, use) => {
    await use(async () => {
      if (platform === 'web') await context.goto('/');
      else await context.closeApp();
    });
  },
})('starts', async ({ start, context }) => {
  await start();
  if (context.platform === 'ios') await context.closeApp();
});
test.extend<{}, { warmed: boolean }, typeof mixedConfig>({
  warmed: [async ({ platform }, use) => { await use(platform === 'ios'); }, { scope: 'worker' }],
}).beforeAll(async ({ warmed }) => { warmed satisfies boolean; });
test.extend<{}, { warmed: boolean }, typeof mixedConfig>({
  // @ts-expect-error a worker fixture never sees a context: engine members are the test's
  warmed: [async ({ context }, use) => { void context; await use(true); }, { scope: 'worker' }],
});
// A fixture a base test declares keeps its type on every target: only app, screen, context, services, and engine members are per target.
const sharedBase = test.extend<{ shared: Pane }>().extend<{}, {}, typeof mixedConfig>();
sharedBase('reads a base fixture on any target', async ({ shared }) => { await shared.goto('/'); });
// A base fixture named like a member an engine adds keeps its type on every target: the member is the context's alone.
const paneBase = test.extend<{ pane: Pane }>().extend<{}, {}, typeof mixedConfig>();
paneBase('reads a base fixture an engine member shares a name with', async ({ pane }) => { await pane.goto('/'); });
// A test's platforms option narrows the context to the targets it keeps.
configTest('runs on web', { platforms: ['web'] }, async ({ platform, context }) => {
  platform satisfies 'web';
  await context.goto('/');
});
configTest('runs on ios', { platforms: ['ios'] }, async ({ context }) => { await context.closeApp(); });
configTest.skipIf(false)('runs on ios after skipIf', { platforms: ['ios'] }, async ({ app, context }) => {
  await app.open('/');
  await context.closeApp();
});
// A targets option keeps every target's context type, and narrows with platforms beside it.
configTest('runs on a named target', { targets: ['phone'], platforms: ['ios'] }, async ({ context }) => { await context.closeApp(); });
// @ts-expect-error targets alone does not narrow the context
configTest('runs on a named target', { targets: ['phone'] }, async ({ context }) => { await context.closeApp(); });
const options: TestOptions = { platforms: ['ios'] };
// @ts-expect-error options typed as TestOptions keep every target
configTest('takes options', options, async ({ context }) => { await context.closeApp(); });
// @ts-expect-error a fixture in the first type argument still needs a definition
test.extend<{ start: () => Promise<void> }, {}, typeof mixedConfig>({});
// An override of the context hands over each target's own.
configTest.extend({ context: async ({ context }, use) => { await use(context); } })('narrows the override', async ({ platform, context }) => {
  if (platform === 'ios') await context.closeApp();
});
// @ts-expect-error the context is the target's, so a string can't be passed to use
configTest.extend({ context: async ({}, use) => { await use('not a context'); } });
// With a string platform, every target still has app and screen.
const stringEngine = defineEngine<undefined, string>({ name: 'plain', version: '1.0.0', platform: 'plain', start: toyStart });
const plainConfig = { targets: [{ engine: stringEngine }, { engine: handsetEngine }] } satisfies E2EConfig;
test.extend<{}, {}, typeof plainConfig>()('opens on a string platform', async ({ app, screen: view }) => {
  await app.open('/');
  void view;
});
// With engines that declare a literal platform, a platform check narrows the context.
const apiEngine = defineEngine({ name: 'api', version: '1.0.0', platform: 'api', start: toyStart });
const plainEngine = defineEngine({ name: 'plain', version: '1.0.0', platform: 'plain', start: toyStart });
const constConfig = {
  targets: [
    { name: 'api', engine: apiEngine, app: { url: 'http://localhost:3000' } },
    { engine: plainEngine, app: { url: 'http://localhost:3000', command: { executable: 'pnpm', args: ['dev'] } } },
    { engine: handsetEngine, app: { bundleId: 'dev.shop.app', launchArguments: ['-reset'], permissions: { camera: 'grant' } } },
  ],
} as const satisfies E2EConfig;
test.extend<{}, {}, typeof constConfig>()('narrows a target platform', async ({ app, platform, context }) => {
  await app.open('/');
  if (platform === 'ios') await context.closeApp();
  platform satisfies 'api' | 'plain' | 'ios';
});
// With an E2EConfig type annotation, the config has no target types, so test.extend rejects it.
const annotatedConfig: E2EConfig = mixedConfig;
// @ts-expect-error the annotated config type is rejected
test.extend<{}, {}, typeof annotatedConfig>();
// @ts-expect-error the annotated config type is rejected with fixture definitions too
test.extend<{ extra: number }, {}, typeof annotatedConfig>({ extra: async ({}, use) => { await use(1); } });
const annotatedTarget: Target = { engine: paneEngine };
const spreadConfig = { targets: [{ ...annotatedTarget, name: 'one' }, { ...annotatedTarget, name: 'two' }] } as const satisfies E2EConfig;
// @ts-expect-error a target spread from an annotated Target has no engine type either
test.extend<{}, {}, typeof spreadConfig>();
// A spread target that adds its own app is still annotated, and so is a helper's Target with a required app.
const appSpreadConfig = { targets: [{ ...annotatedTarget, app: { url: 'http://localhost:3000' } }] } as const satisfies E2EConfig;
// @ts-expect-error an annotated target with an app of its own has no engine type either
test.extend<{}, {}, typeof appSpreadConfig>();
declare function appTarget(): Target & { app: TargetApp };
const helperConfig = { targets: [appTarget()] } satisfies E2EConfig;
// @ts-expect-error a target from a helper typed Target has no engine type either
test.extend<{}, {}, typeof helperConfig>();
// A target spread from an annotated one that sets an inferred engine of its own has engine types again.
interface Kiosk { print(text: string): Promise<void> }
declare function createKiosk(): Kiosk;
const kioskEngine = defineEngine({
  name: 'kiosk', version: '1.0.0', platform: 'kiosk',
  start: startExtending(() => ({ context: createKiosk() })),
});
const sharedTarget: Target = { engine: paneEngine, trace: 'off' };
const sharedConfig = defineConfig({ targets: [{ ...sharedTarget, engine: kioskEngine }] });
test.extend<{}, {}, typeof sharedConfig>()('prints on a kiosk spread from a shared target', async ({ context, platform }) => {
  await context.print('receipt');
  platform satisfies 'kiosk';
});
// A target the config writes is inferred, whether it spreads an app in or not.
declare const serveApp: boolean;
const conditionalConfig = { targets: [{ engine: paneEngine, ...(serveApp ? { app: { url: 'http://localhost:3000' } } : {}) }] } satisfies E2EConfig;
test.extend<{}, {}, typeof conditionalConfig>()('opens a pane beside a conditional app', async ({ context }) => { await context.goto('/'); });
const conditionalConstConfig = { targets: [{ engine: paneEngine, ...(serveApp ? { app: { url: 'http://localhost:3000' } } : {}) }] } as const satisfies E2EConfig;
test.extend<{}, {}, typeof conditionalConstConfig>()('opens a pane beside a const conditional app', async ({ context }) => { await context.goto('/'); });
const conditionalDefined = defineConfig({ targets: [{ engine: paneEngine, ...(serveApp ? { app: { url: 'http://localhost:3000' } } : {}) }] });
test.extend<{}, {}, typeof conditionalDefined>()('opens a pane beside a defined conditional app', async ({ context }) => { await context.goto('/'); });
const inferredEngine = defineEngine({ name: 'tv', version: '1.0.0', platform: 'tv', start: toyStart });
void (inferredEngine.platform satisfies 'tv');
// @ts-expect-error there is no isolation: every handle a worker opens is isolated
void inferredEngine.isolation;
// @ts-expect-error the literal 'ios' requires platform: 'ios' in the spec
defineEngine<undefined, 'ios'>({ name: 'tv', version: '1.0.0', platform: 'android', start: toyStart });
// @ts-expect-error every engine declares the platform it drives
defineEngine({ name: 'tv', version: '1.0.0', start: toyStart });
// @ts-expect-error an engine declares no fixtures: extend() adds members to the test's context
defineEngine({ name: 'tv', version: '1.0.0', platform: 'tv', start: toyStart, fixtures: {} });

// createTest(config) infers the config's target, platform, and service types directly from its argument.
const mixedDefined = defineConfig({
  targets: [
    { name: 'pane', engine: paneEngine },
    { name: 'handset', engine: handsetEngine },
  ],
});
const createdTest = createTest(mixedDefined);
createdTest('narrows on platform or context', async ({ app, platform, context }) => {
  await app.open('/');
  if (platform === 'web') {
    await context.goto('/');
    return;
  }
  await context.closeApp();
});
createdTest('narrows on context.platform', async ({ context }) => {
  if (context.platform === 'web') await context.goto('/');
  else await context.closeApp();
});
// @ts-expect-error closeApp is not on the web context
createdTest('reads closeApp without narrowing', async ({ context }) => { await context.closeApp(); });
// @ts-expect-error goto is not on the ios context
createdTest('reads goto without narrowing', async ({ context }) => { await context.goto('/'); });
createdTest('narrows with platforms option', { platforms: ['web'] }, async ({ context, platform }) => {
  platform satisfies 'web';
  await context.goto('/');
});
// @ts-expect-error context is a test fixture and unavailable in beforeAll
createdTest.beforeAll(async ({ context }) => { void context; });
// Custom fixtures chain onto createTest(config) via .extend().
createdTest.extend<{ extra: string }>({
  extra: async ({ platform, context }, use) => {
    if (platform === 'web') await context.goto('/');
    else await context.closeApp();
    await use('ok');
  },
})('uses custom fixture beside inferred targets', async ({ extra, context }) => {
  extra satisfies string;
  if (context.platform === 'ios') await context.closeApp();
});
// createTest works with inline literals, `as const satisfies E2EConfig`, and plain `satisfies E2EConfig` too.
createTest({ targets: [{ name: 'pane', engine: paneEngine }] })('infers inline literal targets', async ({ context, platform }) => {
  platform satisfies 'web';
  await context.goto('/');
});
createTest(constConfig)('infers const config platforms', async ({ platform, context }) => {
  platform satisfies 'api' | 'plain' | 'ios';
  if (platform === 'ios') await context.closeApp();
});
createTest(mixedConfig)('infers satisfies config targets', async ({ context }) => {
  if (context.platform === 'web') await context.goto('/');
  else await context.closeApp();
});
// createTest rejects annotated configs, annotated targets, and non-config values.
// @ts-expect-error the annotated config type is rejected
createTest(annotatedConfig);
// @ts-expect-error a target spread from an annotated Target has no engine type either
createTest(spreadConfig);
// @ts-expect-error an inline array holding an annotated Target has no engine type either
createTest({ targets: [annotatedTarget] });
// @ts-expect-error a target without an engine is rejected
createTest({ targets: [{ name: 'bad' }] });
// @ts-expect-error createTest requires a config with targets
createTest({});
// @ts-expect-error createTest requires a config object
createTest(42);

// Engines that differ in screens/waitForScreen and MultiContext preserve their narrowed context and create() type through createTest.
declare const singleContextWindowWorker: EngineWorker<EngineExtension<{}, {}, {}, {}, true, App, false>>;
const singleContextWindowEngine = defineEngine({ name: 'desktop-like', version: '1.0.0', platform: 'macos', start: async () => singleContextWindowWorker });
const mixedContextTest = createTest(defineConfig({
  targets: [
    { name: 'macos', engine: singleContextWindowEngine },
    { name: 'ios', engine: handsetEngine },
  ],
}));
mixedContextTest('keeps screens and omits create() on single-context window platform', { platforms: ['macos'] }, async ({ context }) => {
  await context.screens();
  await context.waitForScreen({ title: 'Settings' });
  // @ts-expect-error single-context engine omits context.create()
  await context.create({ name: 'second' });
});
mixedContextTest('preserves engine members on context.create() and omits screens on single-screen platform', { platforms: ['ios'] }, async ({ context }) => {
  await context.closeApp();
  const second = await context.create({ name: 'second' });
  await second.closeApp();
  // @ts-expect-error ios target holds one screen and has no screens()
  await context.screens();
});
// @ts-expect-error context is unavailable in beforeAll on mixed configs too
mixedContextTest.beforeAll(async ({ context }) => { void context; });

// defineConfig types the services an app.command.env function receives from
// the config's services. Data keeps its type, and each function of a
// service's value becomes an async function.
const mailbox = defineService({
  async *start({ signal }) {
    signal satisfies AbortSignal;

    yield {
      url: 'http://127.0.0.1:4010',
      clear: () => {},
      count: (inbox: string) => inbox.length,
      admin: { reset: async () => true },
      sentAt: [new Date()],
    };
  },
});

const servicesConfig = defineConfig({
  services: { mailbox },
  targets: [
    {
      engine: paneEngine,
      app: {
        url: 'http://127.0.0.1:0',
        command: {
          executable: 'node',
          env: async ({ services }) => {
            services.mailbox.url satisfies string;
            services.mailbox.clear() satisfies Promise<void>;
            services.mailbox.count('ada') satisfies Promise<number>;
            services.mailbox.admin.reset() satisfies Promise<boolean>;
            // An async function's promise isn't wrapped in a second one.
            void services.mailbox.admin.reset().then((reset) => reset satisfies boolean);
            services.mailbox.sentAt[0] satisfies Date | undefined;
            // @ts-expect-error the config has no service called sms
            void services.sms;
            // @ts-expect-error count takes a string
            void services.mailbox.count(1);

            return { PORT: '{port}', MAILBOX_URL: services.mailbox.url };
          },
        },
      },
    },
  ],
});

// The config type passed to test.extend types the services fixture in tests, hooks, and fixtures of both scopes.
const servicesTest = test.extend<{}, {}, typeof servicesConfig>();
createTest(servicesConfig)('infers service types through createTest', async ({ services, context }) => {
  services.mailbox.url satisfies string;
  await services.mailbox.clear();
  (await services.mailbox.admin.reset()) satisfies boolean;
  await context.goto('/');
});

servicesTest.beforeEach(async ({ services }) => {
  await services.mailbox.clear();
});

servicesTest.beforeAll(async ({ services }) => {
  services.mailbox.url satisfies string;
});

servicesTest('reads a service', async ({ services, context }) => {
  (await services.mailbox.count('ada')) satisfies number;

  await context.goto(services.mailbox.url);

  // @ts-expect-error a function of a service's value returns a promise in a test
  services.mailbox.count('ada') satisfies number;
  // @ts-expect-error the config has no service called sms
  void services.sms;
});

test.extend<{ inbox: string }, { resetAll: () => Promise<boolean> }, typeof servicesConfig>({
  inbox: async ({ services }, use) => {
    await use(services.mailbox.url);
  },
  resetAll: [
    async ({ services }, use) => {
      await use(() => services.mailbox.admin.reset());
    },
    { scope: 'worker' },
  ],
});

// Without the config type, services is a record of unknown values.
test('reads a service without the config type', async ({ services }) => {
  services satisfies Readonly<Record<string, unknown>>;
  // @ts-expect-error a service's value is unknown without the config type
  void services['mailbox'].url;
});

// A config without services hands env and tests an empty record.
defineConfig({
  targets: [
    {
      engine: paneEngine,
      app: {
        url: 'http://127.0.0.1:0',
        command: {
          executable: 'node',
          env: ({ services }) => {
            // @ts-expect-error the config has no services
            void services.mailbox;

            return { PORT: '{port}' };
          },
        },
      },
    },
  ],
});

// satisfies E2EConfig still takes a config with services, and env sees them untyped.
void ({
  services: { mailbox },
  targets: [
    {
      engine: paneEngine,
      app: {
        url: 'http://127.0.0.1:4000',
        command: {
          executable: 'node',
          env: ({ services }) => ({ MAILBOX: String(services['mailbox']) }),
        },
      },
    },
  ],
} satisfies E2EConfig);

// A config from defineConfig is still an E2EConfig.
void (servicesConfig satisfies E2EConfig);

// A SharedArrayBuffer can't be copied to a test. defineService refuses it,
// and its type in a test is never.
const counters = defineService({
  // @ts-expect-error a SharedArrayBuffer can't be copied to a test
  async *start() {
    yield { shared: new SharedArrayBuffer(8), bytes: new Uint8Array(8) };
  },
});

test.extend<{}, {}, { services: { counters: typeof counters }; targets: [{ engine: typeof paneEngine }] }>()('reads copied buffers', ({ services }) => {
  services.counters.shared satisfies never;
  services.counters.bytes satisfies Uint8Array;
});

defineService({
  // @ts-expect-error a service yields an object
  async *start() {
    yield 'http://127.0.0.1:4010';
  },
});

// defineService takes data, maps, sets, and functions whose arguments and
// results are data, including interfaces.
interface SentEmail {
  to: string;
  subject: string;
}

defineService({
  async *start() {
    const emails: SentEmail[] = [];

    yield {
      received: (address: string) => emails.filter((email) => email.to === address),
      waitFor: async (address: string, { subject }: { subject: RegExp }) => emails.find((email) => email.to === address && subject.test(email.subject)),
      byAddress: new Map([['ada@example.com', new Set(['Welcome'])]]),
      sentTo: new Set([{ to: 'ada@example.com' }]),
      reset: () => {},
    };
  },
});

// defineService refuses values that can't be copied to a test.
defineService({
  // @ts-expect-error a Promise can't be copied to a test
  async *start() {
    yield { ready: Promise.resolve(true) };
  },
});

defineService({
  // @ts-expect-error a function can't take a callback from a test
  async *start() {
    yield { onEmail: (listener: (to: string) => void) => listener('ada@example.com') };
  },
});

defineService({
  // @ts-expect-error a Response has methods, so a function can't return it to a test
  async *start() {
    yield { fetchInbox: async () => new Response('[]') };
  },
});

defineService({
  // @ts-expect-error a function inside a Map can't be copied to a test
  async *start() {
    yield { handlers: new Map([['welcome', () => 'sent']]) };
  },
});

defineService({
  // @ts-expect-error a URL loses its class when it's copied to a test
  async *start() {
    yield { url: new URL('http://127.0.0.1:4010') };
  },
});

defineService({
  // @ts-expect-error a service yields a plain object, not an array
  async *start() {
    yield ['http://127.0.0.1:4010'];
  },
});

defineService({
  // @ts-expect-error a service yields a plain object, not a Map
  async *start() {
    yield new Map([['url', 'http://127.0.0.1:4010']]);
  },
});

defineService({
  // @ts-expect-error a service yields a plain object, not a Date
  async *start() {
    yield new Date();
  },
});

defineService({
  // @ts-expect-error a service yields a plain object, not a function
  async *start() {
    yield () => 'http://127.0.0.1:4010';
  },
});

declare const server: import('node:http').Server;

defineService({
  // @ts-expect-error a server's methods take callbacks
  async *start() {
    yield { server };
  },
});

defineConfig({
  targets: [
    {
      engine: paneEngine,
      app: {
        url: 'http://127.0.0.1:0',
        command: {
          executable: 'node',
          // @ts-expect-error env returns string values
          env: () => ({ PORT: 4000 }),
        },
      },
    },
  ],
});

// defineConfig refuses a key a target doesn't have, as satisfies E2EConfig does, and keeps the target's engine type.
// @ts-expect-error a target's platform is its engine's; the target declares none
defineConfig({ targets: [{ engine: paneEngine, platform: 'web' }] });
// @ts-expect-error a target that sets platform on one branch of a condition is refused too
defineConfig({ targets: [serveApp ? { engine: paneEngine, platform: 'web' } : { engine: paneEngine }] });
const paneDefined = defineConfig({ targets: [{ name: 'pane', engine: paneEngine }] });
test.extend<{}, {}, typeof paneDefined>()('keeps the pane through defineConfig', async ({ context }) => { await context.goto('/'); });
// defineConfig takes the config's type as its first type argument.
type PaneOnlyConfig = { readonly targets: readonly [{ readonly engine: typeof paneEngine }] };
defineConfig<PaneOnlyConfig>({ targets: [{ engine: paneEngine }] });

// defineConfig refuses a key E2EConfig doesn't have, as satisfies E2EConfig does, and still types env from services.
defineConfig({
  services: { mailbox },
  targets: [
    {
      engine: paneEngine,
      app: {
        url: 'http://127.0.0.1:0',
        command: {
          executable: 'node',
          env: ({ services }) => ({ MAILBOX_URL: services.mailbox.url }),
        },
      },
    },
  ],
  // @ts-expect-error E2EConfig has no key called bogus
  bogus: true,
});

// @ts-expect-error E2EConfig has no key called reporter
defineConfig({ reporter: ['list'], targets: [{ engine: paneEngine }] });
// @ts-expect-error E2EConfig has no key called service
defineConfig({ service: { mailbox }, targets: [{ engine: paneEngine }] });

// A service configured behind a condition may be missing from the fixture.
declare const withMailbox: boolean;
const optionalServicesConfig = {
  services: withMailbox ? { mailbox } : {},
  targets: [{ engine: paneEngine }],
} as const satisfies E2EConfig;
test.extend<{}, {}, typeof optionalServicesConfig>()('reads an optional service', async ({ services }) => {
  // @ts-expect-error mailbox is missing when the condition is false
  void services.mailbox.url;
  void services.mailbox?.url;
});

// A service set to undefined starts nothing, and the fixture's value is undefined.
const disabledServiceConfig = defineConfig({
  services: { mailbox: withMailbox ? mailbox : undefined },
  targets: [{ engine: paneEngine }],
});
test.extend<{}, {}, typeof disabledServiceConfig>()('reads a service set to undefined', async ({ services }) => {
  // @ts-expect-error mailbox is undefined when the condition is false
  void services.mailbox.url;
  void services.mailbox?.url;
});

// A test, a group, and a call each pin a configured agent by name.
test('as the buyer', { agent: 'buyer' }, async () => {});
test('traced on retries', { trace: 'on-all-retries', video: 'retain-on-failure' }, async () => {});
test('signed out for the login flow', { sharedSession: false }, async () => {});
// @ts-expect-error sharedSession is a boolean
test('unsigned', { sharedSession: 'no' }, async () => {});
test.describe('untraced', { trace: 'off' }, () => {});
// @ts-expect-error a test's trace is a mode
test('traced', { trace: 'all' }, async () => {});
test.describe('admin flows', { agent: 'admin' }, () => {});
await agent.act('approve it', { agent: 'admin' });
await agent.assert('it is approved', { agent: 'buyer' });
// An agents entry is one plain object: model, how it works, the app's vocabulary, and its tools.
declare const seedCart: ReturnType<typeof defineTool>;
({ targets, agents: { default: { model, judge: model, system: 'Be thorough.', context: 'Plans are called tiers.', tools: { seedCart }, providerOptions: { openai: { reasoningEffort: 'low' } } } } }) satisfies E2EConfig;
// @ts-expect-error context is one string
({ targets, agents: { default: { model, context: ['Plans are called tiers.'] } } }) satisfies E2EConfig;
// A custom brain goes under executor, and keeps the model, judge, context, and budgets.
declare const brain: StepExecutor;
({ targets, agents: { default: { executor: brain, model, judge: model, context: 'Plans are called tiers.', maxModelCalls: 10 } } }) satisfies E2EConfig;
// An executor that declares vision receives the assert option as step.vision.
({ name: 'seeing', vision: true, runStep: async (ctx) => ({ status: 'passed', summary: ctx.step.vision === 'only' ? 'pixels' : 'tree' }) }) satisfies StepExecutor;
// An act call takes tools for itself, and an executor that declares tools receives them as step.tools.
await agent.act('seed the cart', { tools: { seedCart, skipped: undefined } });
// @ts-expect-error a tool comes from defineTool: one act call takes no tool factory
await agent.act('seed the cart', { tools: { seedCart: () => seedCart } });
({ name: 'tooled', tools: true, runStep: async (ctx) => ({ status: 'passed', summary: String(ctx.step.tools?.['seedCart']?.annotations.mutates) }) }) satisfies StepExecutor;
// An executor may answer judgment questions on its own model, and take an extension.
({
  name: 'answering',
  runStep: async () => ({ status: 'passed', summary: '' }),
  answer: async ({ system, prompt, images, attempt, signal }) => {
    void [system satisfies string, prompt satisfies string, images[0]?.data satisfies Uint8Array | undefined, attempt.attemptId, signal.aborted];
    return { text: '{}', modelId: 'own', inputTokens: 1, outputTokens: 1 };
  },
  extend: ({ system, tools }) => {
    void [system satisfies string | undefined, tools?.['seed']?.annotations.mutates];
    return brain;
  },
}) satisfies StepExecutor;
// @ts-expect-error an answer carries its text
({ name: 'answering', runStep: async () => ({ status: 'passed', summary: '' }), answer: async () => ({ modelId: 'own' }) }) satisfies StepExecutor;
brain.extend?.({ system: 'More rules.', tools: { seedCart } }) satisfies StepExecutor | undefined;
// @ts-expect-error vision is a declaration, not a mode
({ name: 'seeing', vision: 'only', runStep: async () => ({ status: 'passed', summary: '' }) }) satisfies StepExecutor;
// @ts-expect-error system belongs to the built-in agent; a custom executor brings its own prompt
({ targets, agents: { default: { executor: brain, system: 'Be thorough.' } } }) satisfies E2EConfig;
// @ts-expect-error tools belong to the built-in agent; a custom executor brings its own
({ targets, agents: { default: { executor: brain, tools: { seedCart } } } }) satisfies E2EConfig;
// @ts-expect-error a bare executor is not an agents entry: pass it as { executor }
({ targets, agents: { default: brain } }) satisfies E2EConfig;
// @ts-expect-error maxTurns left createToolLoopExecutor: the agent's maxModelCalls bounds its turns
createToolLoopExecutor({ name: 'brain', tools: () => ({}), buildPrompt: () => 'go', maxTurns: 3 });
// A custom loop keeps the built-in actions: the grammar tools take the loop's guard, and their rules are text.
createToolLoopExecutor({ name: 'brain', system: BASE_RULES, buildPrompt: () => 'go', tools: (ctx, { guard }) => createGrammarTools(ctx, { guard }) });
// @ts-expect-error the screen presenter stays internal: a caller's first observe shows the whole screen
createGrammarTools(executorContext, { screen: undefined });
// @ts-expect-error failure causes stay internal: e2e mcp counts them, a caller reads the result text
createGrammarTools(executorContext, { onActionFailed: () => undefined });
// An executor outside the AI SDK loop keeps the built-in verdict: complete_step as a tool, its rules as text, and the verdict it collected.
const conclusion = createVerdictTool();
({ complete_step: conclusion.tool }) satisfies ToolSet;
conclusion.verdict() satisfies StepVerdict | undefined;
VERDICT_RULES satisfies string;
// A runtime hard stop narrows to the AgentError the step rethrows untouched.
declare const thrown: unknown;
if (isRuntimeHardStop(thrown)) thrown.code satisfies string;
// An executor registers a key by name and value, or an environment's, and redacts text it cuts itself.
registerProviderKey('agent.key', 'value') satisfies void;
registerProviderKeys({ OPENAI_API_KEY: 'value', UNSET: undefined }) satisfies void;
registerProviderKeys(process.env) satisfies void;
redactSecrets('text') satisfies string;
declare const stepContext: StepExecutorContext;
redactStepText(stepContext, 'text') satisfies string;
// @ts-expect-error a key is registered under a name: the marker shows it
registerProviderKey('value');
// @ts-expect-error only text is redacted: an object's strings are the caller's to walk
redactSecrets({ text: 'text' });
// @ts-expect-error text is redacted for a step: the step's context comes first
redactStepText('text');
// A grammar tool's result is a rendered screen: text, or text with its screenshot.
declare const rendered: ScreenOutput;
if (typeof rendered !== 'string') rendered.pixels.mediaType satisfies string;
// @ts-expect-error limits left the config: maxInputTokens and maxContextBytes are per agent, the rest are fixed by the runner
({ targets, limits: { maxModelTokensPerCall: 1_000 } }) satisfies E2EConfig;

declare const report: Report;
report.run.durationMs satisfies number | undefined;
// @ts-expect-error the field may be absent in older reports
report.run.durationMs satisfies number;
// Every result carries its tags, an empty list when the test declares none.
report.run.results[0]!.tags satisfies readonly string[];
// Every result says which `--repeat-each` run it is, 0 without the flag.
report.run.results[0]!.repeat satisfies number;
// Interrupted tests are counted on their own, never in failed.
report.run.summary.interrupted satisfies number;
// The report carries the exploration record only on an explore run; a finding's evidence is one of the attempt's artifacts.
report.run.explore satisfies { goal: string; findings: readonly { severity: 1 | 2 | 3 | 4 | 5; artifactId?: string | undefined }[] } | undefined;
// A --last-failed rerun carries what it owed and left out as full results, groups, and hook errors, never a looser shape.
report.run.carried satisfies
  | { results: Report['run']['results']; serialGroups: Report['run']['serialGroups']; errors: Report['run']['errors'] }
  | undefined;

// A run test filters narrowed records each filter by name, and every row one left out names it.
report.run.filters satisfies readonly { name: string; candidates: number; excluded: number; note?: string | undefined }[] | undefined;
report.run.results[0]!.skip?.filter satisfies string | undefined;
report.run.results[0]!.expectedFailure?.reason satisfies string | undefined;
report.run.results[0]!.attempts[0]!.expectedFailure?.error?.code satisfies string | undefined;
report.run.filters?.[0]?.outcome satisfies 'failed' | 'timed-out' | undefined;
({ cause: 'fixme', reason: 'fixme: crashes on Android' }) satisfies NonNullable<Report['run']['results'][number]['skip']>;
({ cause: 'todo', reason: 'todo' }) satisfies NonNullable<Report['run']['results'][number]['skip']>;
// @ts-expect-error only a filtered skip names the test filter that left the test out
({ cause: 'explicit', reason: 'not on CI', filter: 'jev' }) satisfies NonNullable<Report['run']['results'][number]['skip']>;
// The change the filters judged is counts only, never a file list: base and files together once git measured it, else why no filter ran.
report.run.changes satisfies
  | { base: string; files: number; skipped?: string | undefined }
  | { skipped: string; base?: undefined; files?: undefined }
  | undefined;
// @ts-expect-error a change git never measured has no file count
({ files: 0, skipped: '--last-failed' }) satisfies NonNullable<Report['run']['changes']>;
// A filter deciding what runs is a setup step named by the filter's name.
if (runEvent.type === 'setup' && runEvent.step.kind === 'filter') runEvent.step.name satisfies string;

// An explore run's events narrow to the exploration's progress.
if (runEvent.type === 'explore') {
  runEvent.progress.phase satisfies 'started' | 'planning' | 'step-started' | 'step-finished' | 'finding' | 'finished';
  if (runEvent.progress.phase === 'finding') runEvent.progress.finding.severity satisfies 1 | 2 | 3 | 4 | 5;
}

// e2e/oauth/*: a constructor takes the model id alone; the login comes from e2e login or E2E_OAUTH_CREDENTIALS.
chatgpt('gpt-5.6-luna') satisfies LanguageModelV4;
copilot('gpt-4.1') satisfies LanguageModelV4;
grok('grok-4') satisfies LanguageModelV4;
opencodeConsole('go/deepseek-v4.1-flash') satisfies LanguageModelV4;
// @ts-expect-error the store and apiUrl options are gone
chatgpt('gpt-5.6-luna', {});
// @ts-expect-error the store and baseURL options are gone
copilot('gpt-4.1', {});
// @ts-expect-error the store and baseURL options are gone
grok('grok-4', {});
// @ts-expect-error a constructor takes the model id alone
opencodeConsole('go/deepseek-v4.1-flash', {});

// agents.<name>: the judge slot beside model, and every budget in one entry.
({ targets: [{ engine }], agents: { default: { model, judge: model, judgmentTimeout: 30_000, maxSteps: 5, maxModelCalls: 10, maxObservationBytes: 1000, maxInputTokens: 32_000, maxContextBytes: 32_768 } } }) satisfies E2EConfig;
// @ts-expect-error the judge is an AI SDK instance like model; a string names no gateway model
({ targets: [{ engine }], agents: { default: { model, judge: 'openai/gpt-5.6-luna-fast' } } }) satisfies E2EConfig;
// @ts-expect-error judgmentTimeout is milliseconds, not a duration string
({ targets: [{ engine }], agents: { default: { model, judgmentTimeout: '30s' } } }) satisfies E2EConfig;
// @ts-expect-error timeout is now judgmentTimeout, and maxTurns is maxModelCalls
({ targets: [{ engine }], agents: { default: { model, timeout: 30_000 } } }) satisfies E2EConfig;

// getByRole takes the accessible name as its second argument, with the other options after it.
void (screen.getByRole('button', 'Sign in') satisfies Locator);
void (screen.getByRole('button', /sign in/i, { exact: false, disabled: false }) satisfies Locator);
// @ts-expect-error a name given positionally cannot be given again in the options
screen.getByRole('button', 'Sign in', { name: 'Sign out' });

// toMatchSchema returns the schema's output, typed; negated, soft, and polled forms follow suit.
declare const userSchema: StandardSchemaV1<unknown, { id: number }>;
void (expect(JSON.parse('{}') as unknown).toMatchSchema(userSchema).id satisfies number);
void (expect(1).not.toMatchSchema(userSchema) satisfies void);
void (expect.soft(1).toMatchSchema(userSchema) satisfies { id: number } | undefined);
// @ts-expect-error a kept soft failure returns undefined, so the output may be missing
void (expect.soft(1).toMatchSchema(userSchema) satisfies { id: number });
// @ts-expect-error a soft double negation is still soft
void (expect.soft(1).not.not.toMatchSchema(userSchema) satisfies { id: number });
void (expect.poll(() => 1).toMatchSchema(userSchema) satisfies Promise<{ id: number }>);
void (expect.poll(() => 1).not.toMatchSchema(userSchema) satisfies Promise<void>);
// @ts-expect-error a schema is a Standard Schema, not a plain object
expect(1).toMatchSchema({ id: 'number' });
// A return-only generic (an engine's `response.json<T>()`) infers no locator or screen from `expect`, and `any` (a DOM `Response.json()`) is a value.
declare function readBody<T = unknown>(): Promise<T>;
void (expect(await readBody()).toMatchSchema(userSchema) satisfies { id: number });
void (expect.soft(await readBody()).toMatchSchema(userSchema) satisfies { id: number } | undefined);
void (expect(JSON.parse('{}')).toMatchSchema(userSchema) satisfies { id: number });
void (expect.soft(JSON.parse('{}')).toMatchSchema(userSchema) satisfies { id: number } | undefined);

// request: each call returns the WebResponse waitForResponse and route.fetch() return.
test('request', async ({ request }) => {
  void (request satisfies APIRequest);
  const created = await request.post('/api/orders', { json: { sku: 'A1' }, headers: { authorization: 'Bearer t' } });
  void (created satisfies WebResponse);
  void (created.status satisfies number);
  void ((await created.body()) satisfies Buffer);
  // @ts-expect-error json() is unknown unless the caller names a type
  void (await created.json()).id;
  void ((await created.json<{ id: number }>()).id satisfies number);
  void (expect(await created.json()).toMatchSchema(userSchema) satisfies { id: number });
  expect(created.status).toBe(201);
  await request.fetch('/api/orders', { method: 'PUT', body: 'raw' });
  await request.get('/api/export', { timeout: 0 });
  await request.get('/api/login', { redirect: 'manual' });
  await request.get('/api/login', { redirect: 'follow' });
  await request.get('/api/login', { redirect: 'error' });
  // @ts-expect-error redirect accepts only follow, manual, or error
  await request.get('/api/login', { redirect: 'none' });
  // @ts-expect-error a timeout is milliseconds, not a string
  await request.get('/api/export', { timeout: '45s' });
  // @ts-expect-error the method goes in request.fetch's options, not a shorthand's
  await request.get('/api/orders', { method: 'POST' });
  // @ts-expect-error a body is a string; an object goes in json
  await request.post('/api/orders', { body: { sku: 'A1' } });
  // toBeOK takes a response, on every expect form, and not a union that may hold something else.
  const maybe = created as WebResponse | undefined;
  // @ts-expect-error a response or undefined is not a response
  expect(maybe).toBeOK();
  // @ts-expect-error a response or undefined is not a response, negated too
  expect(maybe).not.toBeOK();
  // @ts-expect-error a response or undefined is not a response, soft too
  expect.soft(maybe).toBeOK();
  // @ts-expect-error a response or undefined is not a response, polled too
  void expect.poll(() => maybe).toBeOK();
  // A rejection is unknown, so the check is left to the run.
  void (expect(Promise.reject(created)).rejects.toBeOK() satisfies Promise<void>);
  void (expect(created).toBeOK() satisfies void);
  void (expect(created).not.toBeOK() satisfies void);
  void (expect.soft(created).toBeOK() satisfies void);
  void (expect.poll(() => request.get('/api/orders')).toBeOK() satisfies Promise<void>);
  // @ts-expect-error toBeOK takes a response, not its status
  expect(created.status).toBeOK();
  // @ts-expect-error toBeOK takes a response, negated too
  expect(created.status).not.toBeOK();
  // @ts-expect-error toBeOK takes a response, soft too
  expect.soft(created.status).toBeOK();
  // @ts-expect-error toBeOK takes a response, polled too
  void expect.poll(() => 1).toBeOK();
});
// @ts-expect-error a project fixture typed as its own `request` conflicts with the built-in one
test.extend<{ request: { hello(): string } }>({ request: async ({}, use) => { await use({ hello: () => 'mine' }); } });
// @ts-expect-error request is a test fixture, so a worker fixture cannot name it
test.extend<{}, { seeded: number }>({ seeded: [async ({ request }, use) => { void request; await use(1); }, { scope: 'worker' }] });
// @ts-expect-error A function isn't inferred from a return-only generic.
void expect(await readBody()).toPass();

// describe and the hooks are top-level imports too, typed as their test.* forms.
describe('group', { tags: ['smoke'] }, () => {
  beforeEach(async ({ screen: hookScreen }) => void hookScreen);
  afterEach(async ({ app }) => void app);
  beforeAll(({ platform }) => void platform);
  afterAll(({ platform }) => void platform);
});
// @ts-expect-error a describe body is synchronous
describe('async group', async () => {});
// @ts-expect-error a suite hook sees worker fixtures only, and screen is a test fixture on the default test
beforeAll((fixtures) => void fixtures.screen);
beforeAll((fixtures) => void (fixtures satisfies WorkerFixtures));

// Suite execution accepts selection, progress, and cancellation; execution settings live in config.
declare const runResult: RunResult;
void (run() satisfies Promise<RunResult>);
void run({
  cwd: '.', config: { targets }, files: ['tests/a.e2e.ts'],
  interruptSignal: new AbortController().signal,
  onEvent: (event) => { event satisfies RunEvent; },
} satisfies RunOptions);
void run({ config: 'e2e.config.ts' });
void run({ sinceLastRun: true } satisfies RunOptions);
// @ts-expect-error sinceLastRun is a boolean
void run({ sinceLastRun: 'origin/main' });
void run({ changedSince: 'origin/main' } satisfies RunOptions);
// @ts-expect-error changedSince is a git ref
void run({ changedSince: true });
void (runResult.exitCode satisfies RunExitCode);
void (runResult.status satisfies RunStatus);
void (runResult.report satisfies Report);
void (runResult.reportPath satisfies string | undefined);
void (runResult.aiTracePath satisfies string | undefined);
void (((event: RunEvent) => { event.type; }) satisfies RunEventSink);
// @ts-expect-error runtime configuration uses config, not the internal rawConfig name
void run({ rawConfig: { targets } });
// @ts-expect-error targetIds is an internal runner option
void run({ targetIds: ['web'] });
// Suite execution selects with every list option, under the same names.
void run({
  targets: ['web'], tags: ['smoke'], tagMode: 'all', excludeTags: ['slow'], grep: [/^plain$/], grepInvert: [/other/],
  lastFailed: false, shard: { index: 1, total: 2 }, passWithNoTests: true, output: 'out', env: {},
} satisfies RunOptions);
({}) as ListOptions satisfies RunOptions;
// @ts-expect-error grep is an array of RegExp, not strings
void run({ grep: ['plain'] });
// @ts-expect-error freshGraph is a CLI option, not an embedded execution option
void run({ freshGraph: true });
// @ts-expect-error debug terminal output is a CLI option
void run({ debug: true });
// @ts-expect-error public execution settings belong in the config
void run({ workers: 2 });
// @ts-expect-error internal registrations are not part of the public runner
void run({ tests: {} });
// @ts-expect-error outcomes do not expose live resolved configuration
runResult.config;
// @ts-expect-error progress callbacks consume RunEvent, not arbitrary strings
void run({ onEvent: (_event: string) => {} });

// Exploration takes the goal and its budgets beside the project, progress, and cancellation; output settings live in config.
declare const exploreResult: ExploreResult;
void (explore() satisfies Promise<ExploreResult>);
void explore({
  cwd: '.', config: { targets }, goal: 'Explore the login flow and report any bugs', target: 'web', agent: 'default',
  session: 'signed-in', maxSteps: 8, timeoutMs: 600_000,
  interruptSignal: new AbortController().signal,
  onEvent: (event) => { event satisfies RunEvent; },
} satisfies ExploreOptions);
void explore({ config: 'e2e.config.ts' });
void (exploreResult satisfies RunResult);
void (exploreResult.explore.ended satisfies 'finished' | 'skipped' | 'step-limit' | 'time' | 'stuck' | 'aborted');
void (exploreResult.explore.findings[0]?.severity satisfies 1 | 2 | 3 | 4 | 5 | undefined);
void (exploreResult.explore.steps[0]?.status satisfies 'passed' | 'failed' | 'blocked' | 'exhausted' | undefined);
// @ts-expect-error runtime configuration uses config, not the internal rawConfig name
void explore({ rawConfig: { targets } });
// @ts-expect-error configPath is the internal name; config takes the path
void explore({ configPath: 'e2e.config.ts' });
// @ts-expect-error the public explorer renders nothing: reporters are a CLI option
void explore({ reporters: ['list'] });
// @ts-expect-error headed, video, and trace are CLI options; recording settings belong in the config
void explore({ headed: true });
// @ts-expect-error notices are the CLI's stderr lines; progress is onEvent
void explore({ notice: () => {} });
// @ts-expect-error the second signal is the CLI's force-kill ladder, not a caller option
void explore({ forceSignal: new AbortController().signal });
// @ts-expect-error outcomes do not expose live resolved configuration
exploreResult.config;

/** 动态入口仅支持固定目标和文件配置，提交不能改变并发。 */
declare const dynamicRun: DynamicRun;
void (runDynamic({ target: 'web', config: 'e2e.config.ts' }) satisfies DynamicRun);
void (runDynamic({ target: 'web', maxWorkers: 2 }) satisfies DynamicRun);
void (dynamicRun.result satisfies Promise<RunResult>);
void dynamicRun.submit({ jobId: 'one', files: ['tests/a.e2e.ts'] });
void dynamicRun.seal();
// @ts-expect-error 动态执行必须指定固定目标
void runDynamic({});
// @ts-expect-error 动态执行使用文件配置
void runDynamic({ target: 'web', config: { targets } });
// @ts-expect-error 作业不能设置 Worker 上限
void dynamicRun.submit({ jobId: 'one', files: ['tests/a.e2e.ts'], workers: 2 });

// `e2e/runner` lists a selection in process. `config` is a path or a config value; `grep` is RegExp[].
void list({
  cwd: '.', config: 'e2e.config.ts', files: ['tests/a.e2e.ts'], tags: ['smoke'], tagMode: 'all', excludeTags: ['slow'],
  grep: [/^plain$/], grepInvert: [/other/], lastFailed: false, shard: { index: 1, total: 2 }, passWithNoTests: true,
  output: 'out', env: {}, targets: ['web'], changedSince: 'origin/main',
} satisfies ListOptions);
void list({ config: { targets } });
void list({ sinceLastRun: true } satisfies ListOptions);
// A listing can report a file it could not collect instead of failing.
void list({ prefix: 'tests/oa-m', allowUncollected: true });
declare const listResult: ListResult;
listResult.uncollected satisfies readonly { file: string; reason: string }[];
listResult.targetApps satisfies readonly { name: string; url?: string }[];
void isE2EError(new ConfigurationError('NO_TESTS', 'none'));
// @ts-expect-error grep is an array of RegExp, not strings
void list({ grep: ['plain'] });
// @ts-expect-error disposition is run, skip, or filtered
const disposition: ListedPair['disposition'] = 'pending';
void disposition;
// A pair a test filter left out names it.
declare const listedPair: ListedPair;
listedPair.filter satisfies string | undefined;

declare const stepProgress: StepProgress;
if (stepProgress.phase === 'end') stepProgress.cache?.mode satisfies 'self-finalized' | 'agent-concluded' | 'missed' | undefined;
declare const serializedError: SerializedError;
serializedError.code satisfies string;

/** Serial verdict provenance is optional on reports written by older runners. */
type SerialReportAttempt = Report['run']['serialGroups'][number]['attempts'][number];
declare const serialReportAttempt: SerialReportAttempt;
const cutSerialRetry: boolean | undefined = serialReportAttempt.cutRetry;
void cutSerialRetry;
// @ts-expect-error the runner's cut-retry decision is a boolean, never a status string
serialReportAttempt.cutRetry = 'interrupted';

void (screen.getByRole('tab').or(screen.getByText('Discover')) satisfies Locator);
// @ts-expect-error an alternative must be a Locator
void screen.getByRole('tab').or('tab');

await agent.assert('all settings are reachable', { explore: true, maxSteps: 10, maxModelCalls: 6, vision: 'only' });

// @e2e-dev/core: an engine's extend() types the context its sessions hold.
interface Gadget { poke(label: string): Promise<void> }
declare function createGadget(step: EngineStepFactory): Gadget;
const gadgetEngine = defineEngine({
  name: 'gadget', version: '1.0.0', platform: 'web',
  start: async () => ({
    open: async () => ({
      extend: (step: EngineStepFactory) => ({ context: { gadget: createGadget(step) } }),
      dispose: async () => {},
    }),
    dispose: async () => {},
  }),
});
// @ts-expect-error extend returns the members the engine's type names
defineEngine<undefined, 'web', EngineExtension<{ readonly gadget: Gadget }>>({ name: 'gadget', version: '1.0.0', platform: 'web', start: startExtending(() => ({ context: { gadget: { poke: 'no' } } })) });
// A step extend() builds is one recorded, budgeted step: run gets the call first, then the member's arguments.
const steppedEngine = defineEngine({
  name: 'stepped', version: '1.0.0', platform: 'web',
  start: startExtending((step) => ({
    context: {
      resize: step({ name: 'gadget.resize', viewport: (width: number, height: number) => ({ width, height, scale: 1 }) }, async () => {}),
      poke: step({ name: 'gadget.poke', label: (label: string) => `poke ${label}` }, async (call, label: string) => void [call.signal, label]),
    },
  })),
});
defineEngine({
  name: 'stepped', version: '1.0.0', platform: 'web',
  start: startExtending((step) => ({
    // @ts-expect-error a step names itself for reports and traces
    context: { poke: step({}, async () => {}) },
  })),
});
// An engine offers the agent its own tools beside the grammar, by the name the model calls each.
declare const engineTool: ReturnType<typeof defineTool>;
defineEngine({ name: 'tooled', version: '1.0.0', platform: 'web', start: startExtending(() => ({ agentTools: { engineTool } })) });
// @ts-expect-error an engine's agent tool is a defineTool value, never a factory
defineEngine({ name: 'tooled', version: '1.0.0', platform: 'web', start: startExtending(() => ({ agentTools: { engineTool: () => engineTool } })) });
void (gadgetEngine satisfies EngineHandle);
// launch() opens a context typed with the engine's members, flat.
const gadgetSession = await launch(gadgetEngine);
void (gadgetSession satisfies Context<typeof gadgetEngine>);
await gadgetSession.gadget.poke('typed without an argument');
void (gadgetSession.screen satisfies Screen);
void (gadgetSession.agent satisfies Agent);
void ((await gadgetSession.storage.get()) satisfies Blob);
await gadgetSession.storage.set(new Blob());
// @ts-expect-error storage restores a Blob storage.get() read, nothing else
await gadgetSession.storage.set('state');
const gadgetSibling = await gadgetSession.create({ name: 'second', storage: new Blob(), signal: AbortSignal.timeout(1_000) });
await gadgetSibling.gadget.poke('typed on a sibling too');
// @ts-expect-error a launched context has no test-only name
void gadgetSession.name;
// A deprecated fixture the engine keeps is a test fixture only.
const browserSession = await launch(browserEngine);
void (browserSession.metadata.browser satisfies string);
// @ts-expect-error the alias is no member of a launched context
void browserSession.browser;
const steppedSession = await launch(steppedEngine);
void (steppedSession.poke('typed') satisfies Promise<void>);
// @ts-expect-error a step's member takes the arguments its run takes after the call
void steppedSession.poke(1);
const plainSession: Context = gadgetSession;
// @ts-expect-error a context typed by no engine has no engine members
void plainSession.gadget;
void launch(gadgetEngine, { storage: new Blob(), agents: { default: { model } }, cache: 'read-only', secrets: { TOKEN: 'secret-value' } });
// @ts-expect-error launch storage is a Blob
void launch(gadgetEngine, { storage: 'state' });
// @ts-expect-error launch() starts no services, so an agent's tool is the tool, never a factory of one
void launch(gadgetEngine, { agents: { default: { model, tools: { readInbox: () => defineTool({ inputSchema: z.object({}), execute: async () => 'found' }, { mutates: false }) } } } });
void (coreSecrets satisfies CoreSecrets);
// A brand's key is typed by its name, never `unique symbol`: a project that updates `e2e` or an engine alone holds two
// copies of @e2e-dev/core, and their branded types (an engine handle, a locator under `expect`) must still agree.
void (engineBrand satisfies 'e2e.engine.v2');
void (expectationBrand satisfies 'e2e.expectation.v1');
void (locatorBrand satisfies 'e2e.locator');
void (secretBrand satisfies 'e2e.secret');
// A launch and a test share agent options, tools and stores.
void (gadgetSession.agent satisfies Agent);
void ((await gadgetSession.agent.act('checkout', { agent: 'shop' })).summary satisfies string);
// @ts-expect-error a context name scopes recordings
await gadgetSession.agent.act('checkout', { cacheKey: 'checkout' });
// @ts-expect-error createAgent was removed in favor of launch({ agents })
void (await import('@e2e-dev/core/agent')).createAgent;
declare const coreExecutor: CoreStepExecutor;
declare const coreStore: CoreCacheStore;
const coreAgents = { shop: { executor: coreExecutor } } satisfies import('@e2e-dev/core').AgentsConfig;
const coreOptions = { agents: coreAgents, cache: { store: coreStore }, secrets: { PASSWORD: undefined } } satisfies import('@e2e-dev/core').LaunchOptions;
void launch(gadgetEngine, coreOptions);
void defineConfig({ targets: [{ engine: gadgetEngine }], ...coreOptions });
void (builtInAgent() satisfies CoreStepExecutor);
void (defineExecutor({ name: 'script', async runStep(step) { await step.observe(); return { status: 'passed', summary: 'seen' }; } }) satisfies CoreStepExecutor);
declare const runnerOptions: import('../../src/index.ts').ContextOptions;
void (runnerOptions satisfies import('@e2e-dev/core').ContextOptions);
declare const coreApp: import('@e2e-dev/core').AppConfig;
void (coreApp satisfies import('../../src/index.ts').TargetApp);
// @ts-expect-error launch has no session registry
await gadgetSession.create({ name: 'guest', session: 'saved' });
// @ts-expect-error only a runner target labels its environment
void launch(gadgetEngine, { app: { environment: 'test' } });

// An agent's tool may be a factory that builds it from the services, typed from the config's own services.
const lookupTool = defineTool({ inputSchema: z.object({}), execute: async () => 'found' }, { mutates: false });
const toolServicesConfig = defineConfig({
  services: { mailbox },
  targets: [{ engine: paneEngine }],
  agents: {
    default: {
      model,
      tools: {
        lookupTool,
        readInbox: ({ services }) => {
          services.mailbox.url satisfies string;
          services.mailbox.count('ada') satisfies Promise<number>;
          // @ts-expect-error the config has no service called sms
          void services.sms;

          return defineTool({ inputSchema: z.object({}), execute: async () => services.mailbox.count('ada') }, { mutates: false });
        },
        // A tool behind a condition may be left out.
        maybe: withMailbox ? lookupTool : undefined,
      },
    },
  },
});
void (toolServicesConfig satisfies E2EConfig);
test.extend<{}, {}, typeof toolServicesConfig>();
// satisfies E2EConfig takes a factory too, and the factory sees the services untyped.
void ({
  services: { mailbox },
  targets: [{ engine: paneEngine }],
  agents: {
    default: {
      tools: {
        readInbox: ({ services }) => {
          services satisfies Readonly<Record<string, unknown>>;
          void services['mailbox'];

          return lookupTool;
        },
      },
    },
  },
} satisfies E2EConfig);
// A factory written in another file names the services it reads.
type MailboxServices = ServiceValues<{ mailbox: typeof mailbox }>;
const inboxTool = ({ services }: { readonly services: MailboxServices }): ReturnType<typeof defineTool> =>
  defineTool({ inputSchema: z.object({}), execute: async () => services.mailbox.url }, { mutates: false });
void (inboxTool satisfies AgentToolFactory<MailboxServices>);
defineConfig({ services: { mailbox }, targets: [{ engine: paneEngine }], agents: { default: { tools: { inboxTool } } } });
// @ts-expect-error the config starts no mailbox for the factory to read
defineConfig({ targets: [{ engine: paneEngine }], agents: { default: { tools: { inboxTool } } } });
const smsTool = ({ services }: { readonly services: MailboxServices & { readonly sms: { readonly send: (to: string) => Promise<void> } } }) =>
  defineTool({ inputSchema: z.object({}), execute: async () => services.sms.send(services.mailbox.url) }, { mutates: true });
// @ts-expect-error the factory reads an sms service the config doesn't start
defineConfig({ services: { mailbox }, targets: [{ engine: paneEngine }], agents: { default: { tools: { smsTool } } } });
const numericUrlTool = ({ services }: { readonly services: { readonly mailbox: { readonly url: number } } }) =>
  defineTool({ inputSchema: z.object({}), execute: async () => services.mailbox.url }, { mutates: false });
// @ts-expect-error the factory reads the mailbox's url as a number, and the service yields a string
defineConfig({ services: { mailbox }, targets: [{ engine: paneEngine }], agents: { default: { tools: { numericUrlTool } } } });
// A factory that reads a service the config may leave out is refused.
// @ts-expect-error mailbox is missing when the condition is false
defineConfig({ services: withMailbox ? { mailbox } : {}, targets: [{ engine: paneEngine }], agents: { default: { tools: { inboxTool } } } });
// @ts-expect-error nullable agents still checks tool factories
defineConfig({ targets: [{ engine: paneEngine }], agents: withMailbox ? { default: { tools: { inboxTool } } } : undefined });
// @ts-expect-error union tools map still checks tool factories
defineConfig({ targets: [{ engine: paneEngine }], agents: { default: { tools: withMailbox ? { inboxTool } : { lookupTool } } } });
// @ts-expect-error a union agent whose other member has no tools still checks tool factories
defineConfig({ targets: [{ engine: paneEngine }], agents: { default: withMailbox ? { model, tools: { inboxTool } } : { model } } });
// @ts-expect-error a union tools map whose other member is empty still checks tool factories
defineConfig({ targets: [{ engine: paneEngine }], agents: { default: { tools: withMailbox ? { inboxTool } : {} } } });
// @ts-expect-error a union agents map whose other member is empty still checks tool factories
defineConfig({ targets: [{ engine: paneEngine }], agents: withMailbox ? { default: { tools: { inboxTool } } } : {} });
// A factory returns its tool synchronously.
// @ts-expect-error a tool factory can't return a promise
defineConfig({ targets: [{ engine: paneEngine }], agents: { default: { tools: { later: async () => lookupTool } } } });
// @ts-expect-error a tool factory can't return a promise
void ({ targets: [{ engine: paneEngine }], agents: { default: { tools: { later: async () => lookupTool } } } } satisfies E2EConfig);
// An executor entry still takes no tools, factories included.
// @ts-expect-error a custom executor brings its own tools
defineConfig({ targets: [{ engine: paneEngine }], agents: { default: { executor: coreExecutor, tools: { lookup: () => lookupTool } } } });
void launch(gadgetEngine, { agents: { default: { model, tools: { lookupTool } } } });
// @ts-expect-error a custom executor brings its own tools
void launch(gadgetEngine, { agents: { default: { executor: coreExecutor, tools: { lookupTool } } } });

declare const blurTarget: Locator;
void (blurTarget.blur satisfies (options?: ActionOptions) => Promise<void>);
// @ts-expect-error blur accepts action options, not a selector
void blurTarget.blur('input');

void (true satisfies (Exclude<import('e2e/engine').LocatorActionKind, (typeof import('@e2e-dev/core/lib/engine/contract').KNOWN_LOCATOR_ACTION_KINDS)[number]> extends never ? true : false));

// An engine's extension types its screens and app too, so launch() and a config's test.extend read them without a hand-written type.
const webSession = await launch(webEngine());
const plainWeb: Context = await launch(webEngine());
void ((await plainWeb.create()).storage.get() satisfies Promise<Blob>);
void (webSession satisfies WindowContext<WebScreen>);
void ((await webSession.create()).newScreen() satisfies Promise<WebScreen>);
// @ts-expect-error a launched context has no configured target
void webSession.target;
// @ts-expect-error saved test sessions belong to the runner
await webSession.create({ name: 'guest', session: 'saved' });
// web() refuses a launch() without app.url, so its context's baseUrl is a string.
void (webSession.app.baseUrl satisfies string);
void new URL('/api', webSession.app.baseUrl);
void ((await webSession.screens()) satisfies readonly WebScreen[]);
void ((await webSession.newScreen()) satisfies WebScreen);
void ((await webSession.waitForScreen({ title: 'Help' })) satisfies WebScreen);
void (webSession.screen.locator('#save') satisfies Locator);
void (webSession.screen.frameLocator('iframe').locator('#save') satisfies Locator);
// The engine's metadata replaces core's open record: a key it does not declare is a mistake.
void (webSession.metadata.browser satisfies string);
// @ts-expect-error web metadata names its fields
void webSession.metadata.nope;
// @ts-expect-error launch() runs no app process: command belongs to a config target
void launch(webEngine(), { app: { url: 'http://localhost:3000', command: 'pnpm dev' } });
// @ts-expect-error nor does it wait on a readyUrl
void launch(webEngine(), { app: { url: 'http://localhost:3000', readyUrl: 'http://localhost:3000/health' } });
const webConfig = { targets: [{ engine: webEngine(), app: { url: 'http://localhost:3000' } }] } satisfies E2EConfig;
test.extend<{}, {}, typeof webConfig>()('reads the web screens', async ({ app, context, screen: tab }) => {
  void (app.baseUrl satisfies string);
  const [first] = await context.screens();
  void (first?.locator('#save') satisfies Locator | undefined);
  void ((await context.newScreen()).frameLocator('iframe') satisfies FrameScreen);
  void (tab.locator('#save') satisfies Locator);
  void (tab.frameLocator('iframe') satisfies FrameScreen);
  void (context.screen satisfies WebScreen);
  void (context satisfies WebFixtures['context']);
  const guest = await context.create({ name: 'guest', session: 'signed-in' });
  void (guest satisfies WebFixtures['context']);
  void (guest.app.baseUrl satisfies string);
  // @ts-expect-error a web test fixture has no storage API
  void guest.storage;
});
// An engine whose app opens windows, as desktop() and electron() hold them: screens() and waitForScreen(), but no newScreen().
declare const windowsWorker: EngineWorker<EngineExtension<{}, {}, {}, {}, true>>;
const windowsEngine = defineEngine({ name: 'windows', version: '1.0.0', platform: 'macos', start: async () => windowsWorker });
const windowsSession = await launch(windowsEngine);
void ((await windowsSession.screens()) satisfies readonly WindowScreen[]);
void (windowsSession.screen satisfies WindowScreen);
// @ts-expect-error an engine that opens no screen of its own has no newScreen()
void windowsSession.newScreen();
const windowsConfig = { targets: [{ engine: windowsEngine }, { engine: handsetEngine }] } satisfies E2EConfig;
test.extend<{}, {}, typeof windowsConfig>()('reads the windows on the target that has them', async ({ context, screen: view }) => {
  // @ts-expect-error the handset target holds one screen
  await context.screens();
  if (context.platform === 'macos') {
    void ((await context.waitForScreen({ title: 'Settings' })) satisfies WindowScreen);
    void (view satisfies Screen);
  }
});
// @ts-expect-error an engine that leaves its screens untyped holds one: no screens()
void gadgetSession.screens();
// The call primitives engines share, exported through e2e/engine.
declare const primitiveCall: EngineCall;
const callBudget = new CallBudget(primitiveCall, 'kiosk tap');
void (callBudget.run(() => callBudget.send(async () => 'sent')) satisfies Promise<string>);
void (callBudget.withdraw() satisfies () => void);
void (callBudget.sent satisfies boolean);
void (callBudget.waits satisfies typeof callBudget.deadline);
void (callAborted(primitiveCall.signal, 'tap').code satisfies string);
void (raceAbort(async () => 1, primitiveCall.signal, 'tap') satisfies Promise<number>);
void (waitDeadline(1000).remaining() satisfies number);
const callTranslation: CallFailureTranslation = translateCallFailure;
void new CallBudget(primitiveCall, 'kiosk tap', (cause, label, committed) => callTranslation(cause, label, committed));
// @ts-expect-error a translation returns an Error
void new CallBudget(primitiveCall, 'kiosk tap', () => 'failed');
