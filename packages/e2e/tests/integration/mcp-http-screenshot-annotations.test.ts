/**
 * `e2e mcp --http` and screenshot annotations: the gateway proxies the native
 * session tools unchanged, so the screenshot contract a session lists carries
 * `annotations`, a call with a path and annotations saves the outlined PNG, and
 * a call without a path is refused with the child's own `INVALID_ARGUMENT`.
 */

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { decodePng } from '@e2e-dev/core/lib/internal/image';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureApp, type FixtureApp } from '../helpers/fixture-app.ts';
import { connectHttp, invoke, startGateway } from '../helpers/http-gateway.ts';
import { createProject, type FixtureProject } from '../helpers/run-project.ts';

const TOKEN = 'test-token-screenshot-annotations-0123456789';

const CONFIG = `import { web } from '@e2e-dev/web';

export default {
  targets: [{ name: 'web', engine: web(), app: { url: process.env.APP_URL! } }],
  workers: 1,
  retries: 0,
  timeout: 15000,
};
`;

/** The pixels an annotation draws in its accent red (#e00000), antialiasing allowed. */
function annotationPixels(image: { readonly data: Uint8Array }): number {
  let count = 0;
  for (let at = 0; at < image.data.length; at += 4) {
    if (image.data[at]! > 160 && image.data[at + 1]! < 80 && image.data[at + 2]! < 80) count += 1;
  }
  return count;
}

/** The absolute path a `Saved to <path>` screenshot result names. */
function savedScreenshotPath(text: string): string {
  const file = /^Saved to (.+)$/m.exec(text)?.[1];
  if (file === undefined) throw new Error(`no saved screenshot path in: ${text}`);
  return file;
}

describe('e2e mcp --http screenshot annotations', { timeout: 120_000 }, () => {
  let app: FixtureApp;
  let project: FixtureProject;

  beforeAll(async () => {
    app = await startFixtureApp();
    project = createProject({ 'e2e.config.ts': CONFIG });
  });

  afterAll(async () => {
    project?.cleanup();
    await app?.close();
  });

  it('carries the annotations schema, saves an annotated file, and relays the no-path refusal', async () => {
    const gateway = await startGateway(project, app, [{ token: TOKEN, principal: 'annotations' }]);
    const { client, transport } = await connectHttp(gateway.url, TOKEN);
    try {
      // `tools/list` proxies the native tools unchanged; the session catalog
      // behind the `tools` tool is where the screenshot contract is listed.
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining(['open_session', 'tools', 'call', 'close_session']),
      );
      const opened = await invoke(client, 'open_session');
      expect(opened.isError, opened.text).toBe(false);

      const catalog = await invoke(client, 'tools');
      expect(catalog.isError, catalog.text).toBe(false);
      expect(catalog.text).toMatch(/^- screenshot \{[^}]*annotations[^}]*\}/m);
      const detail = await invoke(client, 'tools', { tool: 'screenshot' });
      expect(detail.isError, detail.text).toBe(false);
      expect(detail.text).toContain('"annotations"');
      expect(detail.text).toContain('"target"');

      // The same `call` a stdio client makes: the gateway forwards path and
      // annotations, and the saved file is the annotated full-resolution PNG.
      const saved = await invoke(client, 'call', {
        tool: 'screenshot',
        args: {
          path: 'shots/gateway-annotated.png',
          annotations: [
            { target: { role: 'button', name: 'Increment' }, label: '计数按钮' },
            { target: { role: 'link', name: 'About' }, label: '关于链接' },
          ],
        },
      });
      expect(saved.isError, saved.text).toBe(false);
      const file = savedScreenshotPath(saved.text);
      const image = decodePng(readFileSync(file));
      expect({ width: image.width, height: image.height }).toEqual({ width: 1280, height: 720 });
      expect(annotationPixels(image)).toBeGreaterThan(50);
      expect(readdirSync(path.dirname(file))).toContain(path.basename(file));

      // Annotations without a path are refused by the child, and the gateway
      // returns that result as it arrived.
      const noPath = await invoke(client, 'call', {
        tool: 'screenshot',
        args: { annotations: [{ target: { role: 'button', name: 'Increment' }, label: '没有路径' }] },
      });
      expect(noPath.isError).toBe(true);
      expect(noPath.text).toBe('INVALID_ARGUMENT: screenshot annotations need a path: pass path to save the annotated screenshot');

      // Closing the session stops its browser before the gateway is torn down,
      // so the cleanup below does not race a browser still holding the project.
      const closed = await invoke(client, 'close_session');
      expect(closed.isError, closed.text).toBe(false);
    } finally {
      await transport.terminateSession().catch(() => undefined);
      await client.close().catch(() => undefined);
      await gateway.close();
    }
  }, 120_000);
});
