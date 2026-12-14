/**
 * `@e2e-dev/core`: drive a browser or a device from plain code. No test
 * runner, config file, report, or `expect`. `context.agent` loads the AI SDK
 * on its first call, so a program that never calls it never loads it. The
 * test runner, `e2e`, is built on it.
 */

export { launch, type LaunchOptions } from './launch.ts';
export { secrets } from '../secrets.ts';
export type { AgentConfig, AgentsConfig } from '../types/agent-config.ts';
export type { AppConfig, Secrets, SecretsConfig } from '../types.ts';
export { ConfigurationError, isE2EError, type ErrorCategory, type ErrorDetails } from '../internal/errors.ts';
export type { EngineHandle } from '../engine/index.ts';
export type { Context, ContextStorage, ContextOptions, WindowContext } from '../types/context.ts';
export type { EngineAppOf, EngineContextOf, EngineScreenOf } from '../types/fixtures.ts';
export type { SessionEvent } from '../engine/session.ts';
export type {
  ActionOptions,
  ActOptions,
  Agent,
  App,
  AppScreenshotOptions,
  CacheConfig,
  CacheMode,
  AppPermissionState,
  ClickOptions,
  FilePayload,
  JsonPrimitive,
  JsonValue,
  KeyModifier,
  LaunchArgumentValue,
  LaunchArguments,
  Keyboard,
  Locator,
  LongPressOptions,
  Point,
  PressSequentiallyOptions,
  RecordedVideo,
  RecordedVideoFile,
  RecordedVideoLink,
  RecordingOptions,
  Role,
  RoleAlias,
  RoleOptions,
  ScrollDirection,
  ScrollEdge,
  Screen,
  ScreenCoordinate,
  ScreenMatcher,
  ScreenPoint,
  ScreenshotAnnotation,
  ScreenshotClip,
  Secret,
  SelectOption,
  SwipeOptions,
  SwipePathOptions,
  TapOptions,
  TextMatch,
  TextMatchOptions,
  WindowScreen,
} from '../types.ts';
