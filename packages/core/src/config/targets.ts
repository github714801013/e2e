/**
 * Target resolution: each target's name, platform, engine, and app, resolved
 * once without the run's ports; `bindTargets` puts a run's assigned ports in
 * afterwards, and nothing else.
 */

import type { EngineHandle } from '../engine/index.ts';
import { isEngineHandle } from '../engine/manifest.ts';
import { ConfigurationError } from '../internal/errors.ts';
import { canonicalDigest } from '../internal/ids.ts';
import type { ResolvedRecording } from '../internal/recording-modes.ts';
import type { TargetSession } from '../engine/surface.ts';
import { credentialHandle } from '../secrets.ts';
import type { Credential, Target, TargetSessionConfig } from '../types.ts';
import { checkTargetApp, digestTargetApp, resolveTargetApp, TARGET_KEYS, unknownTargetKey, type ResolvedApp, type TargetAppDeclaration } from './app.ts';
import { isRecord } from '../internal/objects.ts';
import type { ResolvedCredential } from './resolve.ts';
import { describeValue } from './validate.ts';

/** The free port the run assigned to each target whose URL asked for one, by target name. */
export type PortAssignments = Readonly<Record<string, number>>;

/** The declared shared login with its resolved account and stable store key. */
export interface ResolvedTargetSession extends TargetSessionConfig {
  /** The account's handle; the password stays opaque. */
  readonly credential: Credential;
  /** Stable store key: the app's identity and the account, never a run's port. */
  readonly key: string;
}

export interface ResolvedTarget {
  readonly name: string;
  readonly index: number;
  readonly platform: string;
  /** The engine that drives the target, as the config declared it. */
  readonly engine: EngineHandle;
  /** The app under test, on the run's port once it was assigned. */
  readonly app: ResolvedApp;
  /** The app as declared and checked: what `bindTargets` resolves again on the run's port, and what the digest reads. */
  readonly declaredApp: TargetAppDeclaration;
  /** The shared login every test on the target restores, when it declares one. */
  readonly session?: ResolvedTargetSession;
  /** Which attempts on the target record a trace: `--trace`, else the target's `trace`, else the config's, else `on` (`on-first-retry` in CI). A test's own `trace` wins over it. */
  readonly trace: ResolvedRecording;
  /** Which attempts on the target record a video: `--video`, else the target's `video`, else the config's, else `off`. A test's own `video` wins over it. */
  readonly video: ResolvedRecording;
  /** Whether the target runs the tests of one file in parallel: `--fully-parallel`, else the target's `fullyParallel`, else the config's, else false. */
  readonly fullyParallel: boolean;
}

/** A safe artifact path segment: the filename alphabet, and never `.` or `..`, which would name a directory's self or parent. */
export const TARGET_NAME_PATTERN = /^(?!\.+$)[A-Za-z0-9_.-]+$/;

/**
 * Resolves `targets`: each target's name, platform, engine, recordings,
 * `fullyParallel`, and app, without the run's ports.
 */
export function resolveTargets(
  declared: unknown,
  projectRoot: string,
  settings: (target: Pick<Target, 'trace' | 'video' | 'fullyParallel'>, where: string) => Pick<ResolvedTarget, 'trace' | 'video' | 'fullyParallel'>,
  credentials: ReadonlyMap<string, ResolvedCredential>,
): readonly ResolvedTarget[] {
  if (declared === undefined) {
    throw new ConfigurationError(
      'INVALID_CONFIG',
      'targets is required: declare at least one target and the engine that drives it, e.g. targets: [{ engine }]',
    );
  }
  if (!Array.isArray(declared) || declared.length === 0) {
    throw new ConfigurationError('INVALID_CONFIG', 'targets must be a non-empty array');
  }
  const seen = new Set<string>();
  const defaulted = new Set<string>();
  return (declared as readonly unknown[]).map((entry, index): ResolvedTarget => {
    if (!isRecord(entry)) throw new ConfigurationError('INVALID_CONFIG', `targets[${index}] must be an object, got ${describeValue(entry)}`);
    const target = entry as Partial<Target>;
    // Errors raised before the name settles point at the entry itself.
    const where = typeof target.name === 'string' ? `target "${target.name}"` : `targets[${index}]`;
    // What `e2e init --engine none` wrote, `{ platform }` and no engine: one error that says where the platform goes.
    if ('platform' in entry && target.engine === undefined) {
      throw new ConfigurationError(
        'INVALID_CONFIG',
        `${where} needs an engine, and the engine sets the platform. For tests that do not drive a UI, use engine: defineEngine({ name: 'empty', version: '1.0.0', platform: ${describeValue(entry['platform'])} }) from e2e/engine`,
      );
    }
    for (const key of Object.keys(target)) {
      if (!TARGET_KEYS.has(key)) throw unknownTargetKey(where, key);
    }
    if (target.engine === undefined) {
      throw new ConfigurationError(
        'INVALID_CONFIG',
        `${where} needs an engine: name the one that drives it, such as web() from @e2e-dev/web, mobile({ platform }) from @e2e-dev/mobile, or your own defineEngine(...)`,
      );
    }
    if (!isEngineHandle(target.engine)) {
      const got = typeof target.engine === 'string' ? `the string ${JSON.stringify(target.engine)}` : `a ${typeof target.engine}`;
      throw new ConfigurationError(
        'INVALID_CONFIG',
        `${where} engine must be an engine handle, got ${got}; call the engine's factory: web() from @e2e-dev/web, mobile({ platform }) from @e2e-dev/mobile, or your own defineEngine(...)`,
      );
    }
    const { platform } = target.engine;
    const name = targetName(target, platform);
    if (typeof name !== 'string' || !TARGET_NAME_PATTERN.test(name)) {
      const source = target.name === undefined ? " (defaulted from the engine's platform)" : '';
      throw new ConfigurationError(
        'INVALID_CONFIG',
        `invalid target name ${JSON.stringify(name)}${source}; target names are limited to ASCII letters, numbers, "_", "-", and ".", and cannot be only dots`,
      );
    }
    if (seen.has(name)) {
      const hint =
        target.name === undefined || defaulted.has(name)
          ? "; a target without a name is named after its engine's platform, so name one of them"
          : '';
      throw new ConfigurationError('INVALID_CONFIG', `duplicate target name "${name}"${hint}`);
    }
    seen.add(name);
    if (target.name === undefined) defaulted.add(name);
    const { engine } = target;
    const declaredApp = checkTargetApp(name, engine, target.app);
    const app = resolveTargetApp(name, declaredApp, projectRoot);
    const session = resolveSession(name, where, target.session, app, credentials);
    return {
      name,
      index,
      platform,
      engine,
      app,
      declaredApp,
      ...(session === undefined ? {} : { session }),
      ...settings(target, where),
    };
  });
}

/** Keys a target's `session` takes; anything else is refused rather than ignored. */
const SESSION_KEYS: ReadonlySet<string> = new Set(['account', 'login', 'check']);

/**
 * Resolves the shared login a target declares. The app must be addressable
 * and the account must name a configured credential. The store key is the
 * app's identity, the account, and the target's name, so a port a run
 * assigned never changes it and two accounts on one app never share an
 * envelope.
 */
function resolveSession(
  name: string,
  where: string,
  declared: unknown,
  app: ResolvedApp,
  credentials: ReadonlyMap<string, ResolvedCredential>,
): ResolvedTargetSession | undefined {
  if (declared === undefined) return undefined;
  if (!isRecord(declared)) {
    throw new ConfigurationError('INVALID_CONFIG', `${where} session must be an object, got ${describeValue(declared)}`);
  }
  for (const key of Object.keys(declared)) {
    if (!SESSION_KEYS.has(key)) {
      throw new ConfigurationError(
        'INVALID_CONFIG',
        `${where} session has unknown key "${key}"; a session is { account, login, check }`,
      );
    }
  }
  const account = declared['account'];
  const login = declared['login'];
  const check = declared['check'];
  if (typeof account !== 'string' || account.trim() === '') {
    throw new ConfigurationError('INVALID_CONFIG', `${where} session account must be a non-empty string`);
  }
  if (typeof login !== 'function' || typeof check !== 'function') {
    throw new ConfigurationError('INVALID_CONFIG', `${where} session login and check must be functions`);
  }
  if (app.base === undefined) {
    throw new ConfigurationError(
      'INVALID_CONFIG',
      `${where} declares session but its app has no url; a shared login needs an addressable app`,
    );
  }
  const credential = credentials.get(account);
  if (credential === undefined) {
    const known = [...credentials.keys()];
    throw new ConfigurationError(
      'INVALID_CONFIG',
      `${where} session account "${account}" is not configured in credentials${known.length === 0 ? '' : `; configured: ${known.join(', ')}`}`,
    );
  }
  return {
    account,
    login: login as TargetSessionConfig['login'],
    check: check as TargetSessionConfig['check'],
    credential: credentialHandle(credential),
    key: canonicalDigest({ app: app.identity ?? app.base.origin, environment: app.environment, account, target: name }),
  };
}

/**
 * The targets on the run's `ports`: each target's app resolved again on the
 * port assigned to it. Identities, digests, and every check were settled
 * without them.
 */
export function bindTargets(targets: readonly ResolvedTarget[], projectRoot: string, ports: PortAssignments): readonly ResolvedTarget[] {
  return targets.map((target) => ({ ...target, app: resolveTargetApp(target.name, target.declaredApp, projectRoot, Object.hasOwn(ports, target.name) ? ports[target.name] : undefined) }));
}

/**
 * Whether `app.open()` on the target launches a pinned app instead of
 * opening a URL: the target has no app URL, the session's handle relaunches
 * an app in `restart`, and there is an app to relaunch. That is one the
 * engine's `validate` named (`appIdentity`), as on a device, or, on a handle
 * that cannot navigate, the one it launches itself. A browser restarts too,
 * but with no URL it has nothing to open. Explore and an MCP session launch
 * the app before their first observation, the way a test does.
 */
export function launchesPinnedApp(target: Pick<ResolvedTarget, 'app'>, session: Pick<TargetSession, 'app' | 'verbs'>): boolean {
  const { app } = target;
  if (app.base !== undefined || session.app.restart === undefined) return false;
  return app.appIdentity !== undefined || !session.verbs.has('navigate');
}

/**
 * The targets as they enter the config digest. An engine handle holds live
 * functions; its digest identity is the declaration - name, version, and
 * the platform it drives (a named target inherits it, so
 * two workers whose engines declare different platforms must not agree on
 * the digest). The app enters as declared, env values
 * reduced to their names and the run's port never.
 */
export function digestTargets(targets: readonly ResolvedTarget[]) {
  return targets.map(({ name, platform, engine, declaredApp }) => ({
    name,
    platform,
    app: digestTargetApp(declaredApp),
    engine: {
      name: engine.name,
      ...(engine.version === undefined ? {} : { version: engine.version }),
      platform: engine.platform,
    },
  }));
}

/** A target's name: its own, else its engine's platform, so one unnamed target per platform needs none. */
export function targetName(target: { readonly name?: unknown }, platform: string): unknown {
  return target.name === undefined ? platform : target.name;
}
