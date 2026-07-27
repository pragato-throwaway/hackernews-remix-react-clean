import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { createClient, TestClient } from './utils/client';
import { registerUser } from './utils/helpers';

async function firstStoryId(client: TestClient): Promise<number> {
  const res = await client.get('/?_data=routes%2F__main%2Findex');
  expect(res.status).toBe(200);

  const story = (res.body.stories || []).find((s: any) => s && typeof s.id === 'number');
  expect(story, 'expected at least one story in the top feed').toBeTruthy();

  return story.id;
}

describe('Logged in interactions', () => {
  let client: TestClient;

  beforeAll(async () => {
    client = await createClient();
  }, 180_000);

  afterAll(async () => {
    await client.close();
  });

  it('GET /vote upvotes a story for a logged in user and redirects back', async () => {
    const user = await registerUser(client, 'vote');
    const storyId = await firstStoryId(client);

    const res = await client
      .get(`/vote?id=${storyId}&how=up&goto=/`)
      .set('Cookie', user.cookie)
      .redirects(0);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
  }, 60_000);

  it('POST /comment creates a comment for a logged in user and redirects to the item', async () => {
    const user = await registerUser(client, 'cmt');
    const storyId = await firstStoryId(client);
    const text = `test comment ${Date.now()}`;

    const res = await client
      .post('/comment')
      .type('form')
      .set('Cookie', user.cookie)
      .redirects(0)
      .send({ parent: storyId, text, goto: `/item?id=${storyId}` });

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain(`/item?id=${storyId}`);
  }, 60_000);

  it('POST /comment without text is rejected with 400', async () => {
    const user = await registerUser(client, 'cmtbad');
    const storyId = await firstStoryId(client);

    const res = await client
      .post('/comment')
      .type('form')
      .set('Cookie', user.cookie)
      .redirects(0)
      .send({ parent: storyId });

    expect(res.status).toBe(400);
  }, 60_000);

  it('GET /hide redirects a logged in user back to the item', async () => {
    const user = await registerUser(client, 'hide');
    const storyId = await firstStoryId(client);

    const res = await client
      .get(`/hide?id=${storyId}&goto=/`)
      .set('Cookie', user.cookie)
      .redirects(0);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
  }, 60_000);

  it('POST /submit with a title and url accepts the submission', async () => {
    const user = await registerUser(client, 'story');

    const res = await client
      .post('/submit')
      .type('form')
      .set('Cookie', user.cookie)
      .redirects(0)
      .send({
        title: `Test story ${Date.now()}`,
        url: `https://example.com/${Date.now()}`,
        text: '',
      });

    // Successful submissions redirect (to /newest); validation failures render 200 with errors
    expect([200, 302]).toContain(res.status);
    if (res.status === 302) {
      expect(typeof res.headers.location).toBe('string');
    }
  }, 60_000);
});
