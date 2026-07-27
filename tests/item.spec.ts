import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { createClient, TestClient } from './utils/client';

async function firstStoryIdFromHomePage(client: TestClient): Promise<number> {
  const res = await client.get('/');
  expect(res.status).toBe(200);

  const match = res.text.match(/href="\/item\?id=(\d+)"/);
  expect(match, 'expected the home feed to link to at least one story').toBeTruthy();

  return Number((match as RegExpMatchArray)[1]);
}

describe('Story item pages (dynamic route params)', () => {
  let client: TestClient;

  beforeAll(async () => {
    client = await createClient();
  }, 180_000);

  afterAll(async () => {
    await client.close();
  });

  it('GET /item?id=<id from feed> renders the story detail page', async () => {
    const id = await firstStoryIdFromHomePage(client);

    const res = await client.get(`/item?id=${id}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    // Title tag is derived server-side from the loaded story
    expect(res.text).toMatch(/<title>.+\| Hacker News Clone<\/title>/);
    // The story detail row and the comment box are rendered
    expect(res.text).toContain('subtext');
    expect(res.text).toMatch(/id="score_\d+"|points/);
  }, 60_000);

  it('GET /item without an id returns 400', async () => {
    const res = await client.get('/item');

    expect(res.status).toBe(400);
  });

  it('GET /item with an unknown id returns 404', async () => {
    const res = await client.get('/item?id=987654321987');

    expect(res.status).toBe(404);
  }, 30_000);

  it('GET /reply?id=<id> returns 200 HTML', async () => {
    const id = await firstStoryIdFromHomePage(client);

    const res = await client.get(`/reply?id=${id}`);

    expect(res.status).toBe(200);
    expect(res.text).toMatch(/<!DOCTYPE html>/i);
  }, 60_000);
});
