import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { createClient, TestClient } from './utils/client';

describe('Static assets and client bundles', () => {
  let client: TestClient;
  let homeHtml = '';

  beforeAll(async () => {
    client = await createClient();
    const res = await client.get('/');
    homeHtml = res.text;
  }, 180_000);

  afterAll(async () => {
    await client.close();
  });

  it('serves the stylesheet referenced by the rendered HTML', async () => {
    const match = homeHtml.match(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/);
    expect(match, 'expected a stylesheet link in the HTML').toBeTruthy();

    const href = (match as RegExpMatchArray)[1];
    const res = await client.get(href);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/css/);
  });

  it('serves the JS module bundles referenced by the rendered HTML', async () => {
    const srcs = Array.from(homeHtml.matchAll(/<(?:script|link)[^>]+(?:src|href)="(\/build\/[^"]+\.js)"/g)).map(
      (m) => m[1]
    );
    expect(srcs.length).toBeGreaterThan(0);

    for (const src of srcs.slice(0, 3)) {
      // eslint-disable-next-line no-await-in-loop
      const res = await client.get(src);
      expect(res.status, `${src} should be served`).toBe(200);
      expect(res.headers['content-type']).toMatch(/javascript/);
    }
  });

  it('serves public static files (favicon and robots.txt)', async () => {
    const favicon = await client.get('/static/favicon.ico');
    expect(favicon.status).toBe(200);

    const robots = await client.get('/robots.txt');
    expect(robots.status).toBe(200);
    expect(robots.text.toLowerCase()).toContain('user-agent');
  });

  it('serves loader data as JSON for the index route', async () => {
    const res = await client.get('/?_data=routes%2F__main%2Findex');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toHaveProperty('stories');
    expect(Array.isArray(res.body.stories)).toBe(true);
    expect(res.body.stories.length).toBeGreaterThan(0);

    const story = res.body.stories.find((s: any) => !!s);
    expect(typeof story.id).toBe('number');
    expect(typeof story.title).toBe('string');
    expect(typeof story.submitterId).toBe('string');
  });
});
