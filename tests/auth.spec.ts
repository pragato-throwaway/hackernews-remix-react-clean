import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { createClient, TestClient } from './utils/client';
import { cookieHeader, registerUser, TEST_PASSWORD, uniqueUserId } from './utils/helpers';

describe('Registration, login and session flows', () => {
  let client: TestClient;

  beforeAll(async () => {
    client = await createClient();
  }, 180_000);

  afterAll(async () => {
    await client.close();
  });

  it('POST /register creates an account, sets a session cookie and redirects to the profile', async () => {
    const id = uniqueUserId('reg');

    const res = await client
      .post('/register')
      .type('form')
      .redirects(0)
      .send({ id, password: TEST_PASSWORD });

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`/user?id=${id}`);
    expect(cookieHeader(res)).toContain('__session=');
  }, 30_000);

  it('POST /login with valid credentials sets a session cookie and redirects', async () => {
    const user = await registerUser(client, 'login');

    const res = await client
      .post('/login')
      .type('form')
      .redirects(0)
      .send({ id: user.id, password: user.password });

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
    expect(cookieHeader(res)).toContain('__session=');
  }, 30_000);

  it('POST /login honours the goto parameter', async () => {
    const user = await registerUser(client, 'goto');

    const res = await client
      .post('/login')
      .type('form')
      .redirects(0)
      .send({ id: user.id, password: user.password, goto: '/newest' });

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/newest');
  }, 30_000);

  it('POST /login with a wrong password redirects back to /login?how=unsuccessful', async () => {
    const user = await registerUser(client, 'badpw');

    const res = await client
      .post('/login')
      .type('form')
      .redirects(0)
      .send({ id: user.id, password: 'definitely-the-wrong-password' });

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/login?how=unsuccessful');
  }, 30_000);

  it('POST /login with an unknown user does not create a session', async () => {
    const res = await client
      .post('/login')
      .type('form')
      .redirects(0)
      .send({ id: uniqueUserId('ghost'), password: TEST_PASSWORD });

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/login?how=unsuccessful');
  }, 30_000);

  it('POST /register with an already taken id redirects to /login', async () => {
    const user = await registerUser(client, 'dup');

    const res = await client
      .post('/register')
      .type('form')
      .redirects(0)
      .send({ id: user.id, password: TEST_PASSWORD });

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/login');
    expect(res.headers.location).not.toContain(`/user?id=${user.id}`);
  }, 30_000);

  it('POST /register with too short a password is rejected', async () => {
    const res = await client
      .post('/register')
      .type('form')
      .redirects(0)
      .send({ id: uniqueUserId('short'), password: 'abc' });

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/login');
    expect(res.headers.location).not.toMatch(/\/user\?id=/);
  }, 30_000);

  it('GET /logout clears the session and redirects to /login', async () => {
    const user = await registerUser(client, 'lo');

    const res = await client.get('/logout').set('Cookie', user.cookie).redirects(0);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login');
    expect(cookieHeader(res)).toContain('__session=');
  }, 30_000);
});

describe('Protected routes', () => {
  let client: TestClient;

  beforeAll(async () => {
    client = await createClient();
  }, 180_000);

  afterAll(async () => {
    await client.close();
  });

  it('GET /submit redirects anonymous visitors to the login page', async () => {
    const res = await client.get('/submit').redirects(0);

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/login');
  });

  it('GET /submit renders the submit form for a logged in user', async () => {
    const user = await registerUser(client, 'sub');

    const res = await client.get('/submit').set('Cookie', user.cookie);

    expect(res.status).toBe(200);
    expect(res.text).toContain('Submit');
    expect(res.text).toMatch(/name="title"/);
  }, 30_000);

  it('GET /user?id=<me> renders the profile of the logged in user', async () => {
    const user = await registerUser(client, 'prof');

    const res = await client.get(`/user?id=${user.id}`).set('Cookie', user.cookie);

    expect(res.status).toBe(200);
    expect(res.text).toContain(user.id);
    expect(res.text).toMatch(/karma/);
  }, 30_000);

  it('GET /user with an unknown id returns 404', async () => {
    const res = await client.get(`/user?id=${uniqueUserId('nouser')}`);

    expect(res.status).toBe(404);
  }, 30_000);

  it('POST /comment without a session is unauthorized', async () => {
    const res = await client
      .post('/comment')
      .type('form')
      .redirects(0)
      .send({ parent: 1224, text: `hello ${Date.now()}` });

    expect(res.status).toBe(401);
  });

  it('GET /vote without a session redirects to login instead of voting', async () => {
    const res = await client.get('/vote?id=1224&how=up&goto=/').redirects(0);

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/login');
  });
});
