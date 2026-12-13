import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchUserRating, fetchUserSubmissions } from '../src/services/codeforcesApi';

test('identical active personal API calls share requests but completed calls are fetched fresh', async () => {
  const previous = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (url: string) => {
    requests.push(url);
    return new Response(JSON.stringify({ status: 'OK', result: [] }));
  }) as typeof fetch;
  try {
    await Promise.all([fetchUserRating('Example'), fetchUserRating('Example')]);
    assert.equal(requests.filter(url => url.includes('/user.rating')).length, 1);
    await fetchUserRating('Example');
    assert.equal(requests.filter(url => url.includes('/user.rating')).length, 2);
    await Promise.all([fetchUserSubmissions('Example'), fetchUserSubmissions('Example')]);
    assert.equal(requests.filter(url => url.includes('/user.status')).length, 1);
    await fetchUserSubmissions('Example');
    assert.equal(requests.filter(url => url.includes('/user.status')).length, 2);
  } finally { globalThis.fetch = previous; }
});
