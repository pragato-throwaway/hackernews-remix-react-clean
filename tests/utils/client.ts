import { spawn, ChildProcess, execSync } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as net from 'net';
import * as path from 'path';

import request from 'supertest';

export interface TestClient {
  post(path: string): request.Test;
  get(path: string): request.Test;
  patch(path: string): request.Test;
  put(path: string): request.Test;
  delete(path: string): request.Test;
  close(): Promise<void>;
}

/**
 * Deployed mode: hit a real URL over HTTP
 */
class RemoteClient implements TestClient {
  constructor(private baseUrl: string) {}
  post(p: string) {
    return request(this.baseUrl).post(p);
  }
  get(p: string) {
    return request(this.baseUrl).get(p);
  }
  patch(p: string) {
    return request(this.baseUrl).patch(p);
  }
  put(p: string) {
    return request(this.baseUrl).put(p);
  }
  delete(p: string) {
    return request(this.baseUrl).delete(p);
  }
  async close() {}
}

const ROOT_DIR = path.resolve(__dirname, '..', '..');

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address() as net.AddressInfo;
      const { port } = address;
      srv.close(() => resolve(port));
    });
  });
}

function ping(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(!!res.statusCode);
    });
    req.setTimeout(2000, () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
  });
}

async function waitForServer(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // eslint-disable-next-line no-await-in-loop
    if (await ping(url)) return;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for local server at ${url}`);
}

/**
 * Local mode: build the Remix app (if needed) and boot the production
 * Remix App Server (express + @remix-run/serve) on a random free port.
 *
 * The app keeps all of its data in-memory (see src/server/database/cache.ts,
 * seeded from src/server/sample-data.ts), so no external database is needed.
 * The server is started as a child process so that the app's background
 * timers / feed updaters cannot leak into the test runner process.
 */
class LocalClient implements TestClient {
  private child?: ChildProcess;
  private baseUrl = '';

  async init(): Promise<void> {
    const serverBuild = path.join(ROOT_DIR, 'build', 'index.js');
    const browserBuild = path.join(ROOT_DIR, 'public', 'build');

    if (!fs.existsSync(serverBuild) || !fs.existsSync(browserBuild)) {
      // eslint-disable-next-line no-console
      console.log('[test] No Remix build found - building the app (this can take a minute)...');
      execSync('npx remix build', {
        cwd: ROOT_DIR,
        stdio: 'inherit',
        env: { ...process.env, NODE_ENV: 'production' },
      });
    }

    const port = await findFreePort();
    this.baseUrl = `http://127.0.0.1:${port}`;

    this.child = spawn(process.execPath, [require.resolve('@remix-run/serve/cli.js'), 'build'], {
      cwd: ROOT_DIR,
      env: { ...process.env, NODE_ENV: 'production', PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.child.stdout?.on('data', () => undefined);
    this.child.stderr?.on('data', (chunk) => {
      if (process.env.DEBUG_TEST_SERVER) process.stderr.write(chunk);
    });

    await waitForServer(`${this.baseUrl}/`, 90_000);
    // eslint-disable-next-line no-console
    console.log(`[test] Local Remix server ready on ${this.baseUrl}`);
  }

  post(p: string) {
    return request(this.baseUrl).post(p);
  }
  get(p: string) {
    return request(this.baseUrl).get(p);
  }
  patch(p: string) {
    return request(this.baseUrl).patch(p);
  }
  put(p: string) {
    return request(this.baseUrl).put(p);
  }
  delete(p: string) {
    return request(this.baseUrl).delete(p);
  }

  async close(): Promise<void> {
    const child = this.child;
    if (!child || child.exitCode !== null) return;

    await new Promise<void>((resolve) => {
      const done = (): void => resolve();
      child.once('exit', done);
      child.kill('SIGTERM');
      setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
        resolve();
      }, 5000);
    });
  }
}

export async function createClient(): Promise<TestClient> {
  const appUrl = process.env.APP_URL;
  if (appUrl) {
    // eslint-disable-next-line no-console
    console.log(`[test] Running against deployed app: ${appUrl}`);
    return new RemoteClient(appUrl.replace(/\/$/, ''));
  }
  // eslint-disable-next-line no-console
  console.log('[test] Running locally with the in-memory (sample data) app');
  const client = new LocalClient();
  await client.init();
  return client;
}
