import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { createClient, TestClient } from './utils/client';

describe('Server-rendered pages', () => {
  let client: TestClient;

  beforeAll(async () => {
    client = await createClient();
  }, 180_000);

  afterAll(async () => {
    await client.close();
  });

  it('GET / returns 200 with the rendered Hacker News home page', async () => {
    const res = await client.get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toMatch(/<!DOCTYPE html>/i);
    expect(res.text).toContain('<title>Hacker News Clone</title>');
    // The header nav is rendered server-side on every main page
    expect(res.text).toContain('Hacker News');
    expect(res.text).toContain('href="/newest"');
  });

  it('GET / renders a feed of stories with rank, title and comment links', async () => {
    const res = await client.get('/');

    expect(res.status).toBe(200);
    expect(res.text).toContain('class="itemlist"');
    // Rendered stories link to their item page and expose a "More" pagination link
    expect(res.text).toMatch(/href="\/item\?id=\d+"/);
    expect(res.text).toContain('morelink');
  });

  it.each([
    ['/newest', 'New Links'],
    ['/best', undefined],
    ['/ask', undefined],
    ['/show', undefined],
    ['/jobs', undefined],
    ['/newcomments', undefined],
    ['/front', undefined],
    ['/login', 'Login'],
    ['/formatdoc', undefined],
    ['/newsguidelines', undefined],
    ['/newsfaq', undefined],
    ['/security', undefined],
    ['/dmca', undefined],
    ['/lists', undefined],
    ['/leaders', undefined],
  ])('GET %s returns 200 HTML', async (routePath, expectedText) => {
    const res = await client.get(routePath as string);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toMatch(/<!DOCTYPE html>/i);
    expect(res.text).toContain('</html>');
    if (expectedText) {
      expect(res.text).toContain(expectedText);
    }
  });

  it('GET /?p=2 paginates the top feed', async () => {
    const first = await client.get('/');
    const second = await client.get('/?p=2');

    expect(second.status).toBe(200);
    expect(second.text).toContain('class="itemlist"');
    // Page 2 offers a link onwards to page 3
    expect(second.text).toContain('?p=3');
    expect(second.text).not.toBe(first.text);
  });

  it('GET /unknown-route returns 404', async () => {
    const res = await client.get(`/definitely-not-a-route-${Date.now()}`);

    expect(res.status).toBe(404);
  });
});
