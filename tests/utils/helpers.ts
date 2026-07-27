import type { TestClient } from './client';

/** Generates a unique, valid user id (3-30 chars, no collisions on shared DBs). */
export function uniqueUserId(prefix = 'tu'): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}${Date.now().toString(36)}${rand}`.slice(0, 30);
}

export const TEST_PASSWORD = 'supersecret123';

/** Returns the raw `set-cookie` header values of a response. */
export function getSetCookies(res: { headers: Record<string, any> }): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

/** Turns `set-cookie` headers into a single `Cookie` request header value. */
export function cookieHeader(res: { headers: Record<string, any> }): string {
  return getSetCookies(res)
    .map((c) => c.split(';')[0])
    .join('; ');
}

export interface RegisteredUser {
  id: string;
  password: string;
  cookie: string;
}

/** Registers a brand new user over HTTP and returns its session cookie. */
export async function registerUser(client: TestClient, prefix = 'tu'): Promise<RegisteredUser> {
  const id = uniqueUserId(prefix);
  const res = await client
    .post('/register')
    .type('form')
    .redirects(0)
    .send({ id, password: TEST_PASSWORD });

  if (res.status !== 302) {
    throw new Error(`Unexpected register status ${res.status}`);
  }

  const location = String(res.headers.location || '');
  if (!location.includes(id)) {
    throw new Error(`Registration failed, redirected to ${location}`);
  }

  return { id, password: TEST_PASSWORD, cookie: cookieHeader(res) };
}
