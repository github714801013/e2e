/**
 * The `e2e mcp --http` gateway: Streamable HTTP in front of one `e2e mcp`
 * stdio child per MCP session. The socket is the trust boundary, so Host and
 * Origin are checked before the Bearer token, the token before a session is
 * created, and a session id is only usable by the principal that opened it.
 */

import { createReadStream } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isInitializeRequest } from '@modelcontextprotocol/server';
import { ConfigurationError, errorMessage } from '@e2e-dev/core/lib/internal/errors';
import { processSecrets } from '@e2e-dev/core/lib/run/secrecy';
import { AccountStore } from './accounts.ts';
import { handleAdminRequest } from './accounts-admin.ts';
import {
  authenticate,
  clientAddress,
  DEFAULT_MAX_RUNS,
  DEFAULT_MAX_WORKERS,
  defaultHosts,
  defaultOrigins,
  hostAllowed,
  isJobMcpTool,
  normalizeAddress,
  originAllowed,
  RUN_TIMEOUT_MS,
  type HttpMcpOptions,
  type HttpMcpToken,
} from './config.ts';
import { headerFileName } from './job-artifacts.ts';
import { JobService } from './jobs.ts';
import { SessionQuota } from './quota.ts';
import { ScriptService } from './scripts.ts';
import { HttpSession, withRequestBaseUrl, type SessionHooks } from './session.ts';

/** A running gateway; `closed` resolves after a signal or `close()`. */
export interface HttpMcpHandle {
  readonly url: string;
  readonly port: number;
  readonly closed: Promise<void>;
  close(): Promise<void>;
}

/** Serves until `close()` or `options.signal`; resolves once listening. */
export async function serveHttpMcp(options: HttpMcpOptions): Promise<HttpMcpHandle> {
  const sessions = new Map<string, HttpSession>();
  /** Sessions being closed whose child is still stopping. */
  const closingSessions = new Set<Promise<void>>();
  /** Ids of those sessions: not reusable until their quota slot is released. */
  const closingIds = new Set<string>();
  const quota = new SessionQuota(options.maxSessionsPerDomain);
  const startedAt = Date.now();
  let closing = false;
  let resolveClosed!: () => void;
  const closed = new Promise<void>((resolve) => {
    resolveClosed = resolve;
  });
  const http = createServer();
  http.on('request', (request, response) => {
    void handle(request, response).catch((cause: unknown) => {
      options.log(`request failed: ${processSecrets.redact(errorMessage(cause))}`);
      if (!response.headersSent) sendJson(response, 500, { error: 'internal_error' });
      else response.destroy();
    });
  });

  const accounts = new AccountStore({
    directory: options.accountsDir,
    baseTargetsFile: options.baseTargetsFile,
  });
  // Created before binding: a test root the script tools cannot use is a
  // configuration failure, not something to discover on the first call.
  const scripts = await ScriptService.create({
    root: options.testRoot,
    configPath: options.configPath,
    cliEntry: options.cliEntry,
    env: options.env,
    accounts,
    log: options.log,
  });
  // Only a gateway that can hand out a job tool owns the job store and the
  // Runner children; every other gateway never creates the temp-dir job store.
  const jobs = options.tokens.some((token) => token.tools.some(isJobMcpTool))
    ? await JobService.create({
        cwd: options.cwd,
        configPath: options.configPath,
        env: options.env,
        accounts,
        maxWorkers: options.maxWorkers ?? DEFAULT_MAX_WORKERS,
        maxRuns: options.maxRuns ?? DEFAULT_MAX_RUNS,
        runTimeoutMs: options.runTimeoutMs ?? RUN_TIMEOUT_MS,
        ...(options.jobTimeoutMs === undefined ? {} : { jobTimeoutMs: options.jobTimeoutMs }),
        ...(options.authTimeoutMs === undefined ? {} : { authTimeoutMs: options.authTimeoutMs }),
        ...(options.retentionMs === undefined ? {} : { retentionMs: options.retentionMs }),
        ...(options.startupTimeoutMs === undefined ? {} : { startupTimeoutMs: options.startupTimeoutMs }),
        log: options.log,
      })
    : undefined;
  await listen(http, options.host, options.port);
  const bound = http.address();
  const port = typeof bound === 'object' && bound !== null ? bound.port : options.port;
  // Defaults are computed after binding so `--port 0` allows exactly the
  // loopback names for the port the OS chose.
  const allowedHosts = options.allowedHosts ?? defaultHosts(port);
  const allowedOrigins = options.allowedOrigins ?? defaultOrigins(port);
  const displayHost = options.host === '0.0.0.0' || options.host === '::' ? '127.0.0.1' : options.host.includes(':') ? `[${options.host}]` : options.host;
  const url = `http://${displayHost}:${port}${options.path}`;

  const hooks: SessionHooks = {
    onInitialized: (id) => options.log(`session ${id} initialized`),
    onDeleted: (id) => {
      void closeById(id, 'client closed');
    },
    onChildGone: (id) => {
      void closeById(id, 'child exited');
    },
    onNativeResult: (id, name, result) => {
      if (result.isError === true) return;
      if (name === 'close_session') {
        quota.release(id);
        return;
      }
      if (name !== 'open_session') return;
      const session = sessions.get(id);
      if (session === undefined) return;
      const opened = openedTarget(result.structuredContent);
      if (opened === undefined) {
        options.log(`session ${id} opened a target without its structured metadata; the domain quota does not count it`);
        return;
      }
      const domain = domainOf(opened);
      const reclaimed = quota.occupy(id, session.token.principal, domain);
      if (reclaimed === undefined) return;
      options.log(`session ${reclaimed} reclaimed for "${session.token.principal}" on ${domain} (limit ${options.maxSessionsPerDomain})`);
      void closeById(reclaimed, 'reclaimed for its domain quota');
    },
  };

  function touch(session: HttpSession): void {
    if (session.timer !== undefined) clearTimeout(session.timer);
    session.timer = undefined;
    if (session.closing) return;
    if (session.inFlight === 0 && options.sessionIdleMs > 0) {
      session.timer = setTimeout(() => {
        void closeById(session.id, 'idle timeout');
      }, options.sessionIdleMs);
      session.timer.unref();
    }
  }

  /** A request, or the stream it keeps open, is activity: no idle reaping. */
  function begin(session: HttpSession): void {
    session.inFlight += 1;
    quota.touch(session.id);
    if (session.timer !== undefined) {
      clearTimeout(session.timer);
      session.timer = undefined;
    }
  }

  function end(session: HttpSession): void {
    session.inFlight -= 1;
    if (session.inFlight === 0) touch(session);
  }

  async function closeById(id: string, reason: string): Promise<void> {
    const session = sessions.get(id);
    if (session === undefined) return;
    // Drop the map entry at once: the id is already unusable (`closing`
    // answers 404), while the domain quota keeps counting the session until
    // its child stops.
    sessions.delete(id);
    closingIds.add(id);
    const done = session.close();
    closingSessions.add(done);
    try {
      await done;
    } finally {
      closingSessions.delete(done);
      // A closing session still owns its browser until the child exits.
      quota.release(id);
      closingIds.delete(id);
    }
    options.log(`session ${id} closed (${reason})`);
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (closing) {
      sendJson(response, 503, { error: 'shutting_down' });
      return;
    }
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    const remote = clientAddress(
      request.socket.remoteAddress,
      header(request.headers['x-forwarded-for']),
      options.trustedProxies,
    );
    if (!hostAllowed(request.headers.host, allowedHosts) || !originAllowed(request.headers.origin, allowedOrigins)) {
      options.log(`${request.method ?? '?'} ${pathname} refused from ${remote}: host or origin not allowed`);
      sendJson(response, 403, { error: 'forbidden' });
      return;
    }
    if (pathname === '/healthz') {
      sendJson(response, 200, {
        status: 'ok',
        version: options.version,
        sessions: sessions.size,
        uptimeMs: Date.now() - startedAt,
      });
      return;
    }
    // The account pool's admin API is gated by its own credential, never by an
    // MCP token. When the credential is unset the path falls through to 404.
    if (
      await handleAdminRequest(request, response, pathname, {
        token: options.adminToken,
        accounts,
        log: options.log,
      })
    ) {
      return;
    }
    // `<MCP path>/artifacts/<jobId>/<index>` is the one route beside the MCP
    // endpoint: a tool returns the URL, and a plain GET streams the bytes.
    const artifactsPrefix = `${options.path}/artifacts/`;
    if (pathname.startsWith(artifactsPrefix)) {
      await serveArtifact(request, response, pathname.slice(artifactsPrefix.length), options, jobs, remote);
      return;
    }
    if (pathname !== options.path) {
      sendJson(response, 404, { error: 'not_found' });
      return;
    }
    const token = authenticate(request.headers.authorization, options.tokens);
    if (token === undefined) {
      options.log(`unauthorized ${request.method ?? '?'} ${pathname} from ${remote}`);
      response.setHeader('www-authenticate', 'Bearer realm="e2e mcp"');
      sendJson(response, 401, { error: 'unauthorized' });
      return;
    }
    const sessionId = header(request.headers['mcp-session-id']);
    if (sessionId !== undefined) {
      const session = sessions.get(sessionId);
      if (session === undefined) {
        // A client whose session is gone can re-initialize under the id it
        // still holds; the fresh transport answers with that same id.
        const body = request.method === 'POST' && UUID_PATTERN.test(sessionId) ? await readBody(request, options.maxBodyBytes) : undefined;
        if (body !== undefined && isInitializeBody(body)) {
          await openAndForward(request, response, token, remote, body, sessionId);
          return;
        }
        sendJson(response, 404, { error: 'session_not_found' });
        return;
      }
      // Bound to the exact token, not only its principal: two tokens of one
      // principal can grant different tools, and a session keeps the set it
      // was opened with.
      if (session.token !== token) {
        options.log(`session ${sessionId} refused for principal "${token.principal}" from ${remote}`);
        sendJson(response, 403, { error: 'session_forbidden' });
        return;
      }
      if (session.closing) {
        sendJson(response, 404, { error: 'session_not_found' });
        return;
      }
      begin(session);
      try {
        await forward(request, response, session);
      } finally {
        end(session);
      }
      return;
    }
    if (request.method !== 'POST') {
      sendJson(response, 400, { error: 'session_required' });
      return;
    }
    await openAndForward(request, response, token, remote, undefined);
  }

  /**
   * Opens a session and forwards its initialize. `reusedId` is the id a
   * client asked for after losing its session; any other id is generated.
   */
  async function openAndForward(
    request: IncomingMessage,
    response: ServerResponse,
    token: HttpMcpToken,
    remote: string,
    body: Buffer | undefined,
    reusedId?: string,
  ): Promise<void> {
    const session = new HttpSession(options, token, scripts, jobs, accounts, hooks, reusedId);
    // Hold the slot before the first await, so two concurrent initializes
    // cannot both pass the limit check. A duplicate re-initialize cannot
    // replace a live session, and one still closing owns its id until its
    // quota slot is released.
    if (sessions.has(session.id) || closingIds.has(session.id)) {
      sendJson(response, 404, { error: 'session_not_found' });
      return;
    }
    sessions.set(session.id, session);
    try {
      await session.connect();
    } catch (cause) {
      await session.close();
      sessions.delete(session.id);
      throw cause;
    }
    options.log(
      reusedId === undefined
        ? `session ${session.id} opened for principal "${token.principal}" from ${remote}`
        : `session ${session.id} regenerated for a reused session id for principal "${token.principal}" from ${remote}`,
    );
    begin(session);
    try {
      await forward(request, response, session, body);
    } catch (cause) {
      end(session);
      await closeById(session.id, 'failed initialize');
      throw cause;
    }
    end(session);
    if (!session.initialized) await closeById(session.id, 'initialize failed');
  }

  async function forward(request: IncomingMessage, response: ServerResponse, session: HttpSession, body?: Buffer): Promise<void> {
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    response.once('close', abort);
    try {
      const web = toWebRequest(request, controller.signal, body);
      // A tool that returns a link names the URL the client reached this
      // gateway through, not the address the socket happens to bind.
      const baseUrl = `${requestScheme(request, options.trustedProxies)}://${request.headers.host ?? 'localhost'}${options.path}`;
      const answer = await withRequestBaseUrl(baseUrl, () => session.transport.handleRequest(web));
      await writeResponse(response, answer);
    } finally {
      response.off('close', abort);
    }
  }

  async function close(): Promise<void> {
    if (closing) {
      await closed;
      return;
    }
    closing = true;
    for (const id of sessions.keys()) await closeById(id, 'server shutdown');
    // A DELETE that landed while the loop ran may still be stopping its child.
    while (closingSessions.size > 0) await Promise.all(closingSessions);
    // Jobs outlive any one session, so they are stopped with the gateway.
    await jobs?.close();
    await new Promise<void>((resolve) => {
      http.close(() => resolve());
      http.closeAllConnections();
    });
    resolveClosed();
  }

  options.signal?.addEventListener('abort', () => {
    void close();
  }, { once: true });

  return { url, port, closed, close };
}

function listen(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    // An address the server cannot bind is a configuration failure (exit 2),
    // not an uncaught error, so a script can tell a bad flag from a bad run.
    const fail = (cause: Error): void => {
      reject(new ConfigurationError('INVALID_ARGUMENT', `cannot listen on ${host}:${port}: ${errorMessage(cause)}`));
    };
    server.once('error', fail);
    server.listen(port, host, () => {
      server.off('error', fail);
      resolve();
    });
  });
}

function toWebRequest(request: IncomingMessage, signal: AbortSignal, buffered?: Buffer): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else if (value !== undefined) headers.set(name, value);
  }
  const url = `http://${request.headers.host ?? 'localhost'}${request.url ?? '/'}`;
  // A body already read to decide whether it is an initialize goes in as is;
  // the stream is spent.
  if (buffered !== undefined) {
    return new Request(url, {
      ...(request.method === undefined ? {} : { method: request.method }),
      headers,
      body: new Uint8Array(buffered),
      signal,
    });
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const body = hasBody ? (Readable.toWeb(request) as ReadableStream<Uint8Array>) : undefined;
  const init = { method: request.method, headers, body, signal, duplex: 'half' } as RequestInit & { duplex: 'half' };
  return new Request(url, init);
}

/** The shape of every id this gateway hands out: a fresh UUID. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Reads a request body up to the transport's limit. A larger body is not
 * inspected: its call answers 404 as it did before regeneration existed.
 */
async function readBody(request: IncomingMessage, limit: number): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) return undefined;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

/** True when the body is the one initialize request a transport would accept. */
function isInitializeBody(body: Buffer): boolean {
  try {
    const message: unknown = JSON.parse(body.toString('utf8'));
    if (Array.isArray(message)) return message.length === 1 && isInitializeRequest(message[0]);
    return isInitializeRequest(message);
  } catch {
    return false;
  }
}

async function writeResponse(response: ServerResponse, answer: Response): Promise<void> {
  response.statusCode = answer.status;
  answer.headers.forEach((value, name) => {
    response.setHeader(name, value);
  });
  if (answer.body === null) {
    response.end();
    return;
  }
  const reader = answer.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (response.destroyed) {
        await reader.cancel().catch(() => undefined);
        break;
      }
      if (!response.write(Buffer.from(value))) await drained(response);
    }
  } finally {
    response.end();
  }
}

/** Resolves when a backpressured response can take more, or when it is gone. */
function drained(response: ServerResponse): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (): void => {
      response.off('drain', done);
      response.off('close', done);
      response.off('error', fail);
      resolve();
    };
    const fail = (error: Error): void => {
      response.off('drain', done);
      response.off('close', done);
      response.off('error', fail);
      reject(error);
    };
    response.once('drain', done);
    response.once('close', done);
    response.once('error', fail);
  });
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Streams one stored artifact. Unknown jobs, another principal's job, and a
 * missing index all answer 404: the route never confirms that a job exists.
 */
async function serveArtifact(
  request: IncomingMessage,
  response: ServerResponse,
  route: string,
  options: HttpMcpOptions,
  jobs: JobService | undefined,
  remote: string,
): Promise<void> {
  const segments = route.split('/');
  const jobId = segments.length === 2 ? decodeSegment(segments[0]!) : undefined;
  const indexText = segments.length === 2 ? segments[1]! : '';
  const index = /^(?:0|[1-9][0-9]*)$/.test(indexText) ? Number(indexText) : Number.NaN;
  if (jobId === undefined || !Number.isSafeInteger(index)) {
    sendJson(response, 404, { error: 'not_found' });
    return;
  }
  if (request.method !== 'GET') {
    response.setHeader('allow', 'GET');
    sendJson(response, 405, { error: 'method_not_allowed' });
    return;
  }
  const token = authenticate(request.headers.authorization, options.tokens);
  if (token === undefined) {
    options.log(`unauthorized GET ${request.url ?? ''} from ${remote}`);
    response.setHeader('www-authenticate', 'Bearer realm="e2e mcp"');
    sendJson(response, 401, { error: 'unauthorized' });
    return;
  }
  if (jobs === undefined) {
    sendJson(response, 404, { error: 'not_found' });
    return;
  }
  // The listing is the only way to learn a URL, so the same grant gates the
  // download: another tool's token does not read artifacts by guessing ids.
  if (!token.tools.includes('list_test_artifacts')) {
    options.log(`artifact GET refused for principal "${token.principal}" from ${remote}: tool not granted`);
    sendJson(response, 403, { error: 'forbidden' });
    return;
  }
  const artifact = await jobs.artifactFile(token, jobId, index);
  if (artifact === undefined) {
    sendJson(response, 404, { error: 'not_found' });
    return;
  }
  response.statusCode = 200;
  response.setHeader('content-type', artifact.mediaType);
  response.setHeader('content-length', String(artifact.size));
  response.setHeader('content-disposition', contentDisposition(artifact.fileName));
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('cache-control', 'private, no-store');
  try {
    await pipeline(createReadStream(artifact.path), response);
  } catch (cause) {
    // A client that stops mid-download is not a gateway failure.
    if (!response.destroyed) throw cause;
  }
}

/** The scheme a client used: plain http on the socket, or a trusted proxy's forward. */
function requestScheme(request: IncomingMessage, trusted: readonly string[]): 'http' | 'https' {
  const forwarded = header(request.headers['x-forwarded-proto']);
  if (forwarded !== undefined && trusted.includes(normalizeAddress(request.socket.remoteAddress))) {
    const first = forwarded.split(',')[0]?.trim().toLowerCase();
    if (first === 'https' || first === 'http') return first;
  }
  return 'http';
}

/** A download name that reaches no header as a delimiter. */
function contentDisposition(fileName: string): string {
  const ascii = headerFileName(fileName);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName).replaceAll("'", '%27')}`;
}

function decodeSegment(value: string): string | undefined {
  try {
    const decoded = decodeURIComponent(value);
    return decoded === '' ? undefined : decoded;
  } catch {
    return undefined;
  }
}

/** The target an `open_session` result names, from its structured content. */
function openedTarget(value: unknown): { target: string; appUrl?: string | undefined } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record['target'] !== 'string' || record['target'] === '') return undefined;
  return {
    target: record['target'],
    ...(typeof record['appUrl'] === 'string' && record['appUrl'] !== '' ? { appUrl: record['appUrl'] } : {}),
  };
}

/** The quota key: the app URL's host, or the target name for a target without a URL. */
function domainOf(opened: { target: string; appUrl?: string | undefined }): string {
  if (opened.appUrl !== undefined) {
    try {
      return new URL(opened.appUrl).host;
    } catch {
      // A malformed URL falls back to the target name.
    }
  }
  return opened.target;
}
