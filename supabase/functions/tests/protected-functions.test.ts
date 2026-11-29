import assert from 'node:assert/strict';

const owner = '00000000-0000-4000-8000-000000000001';
const otherUser = '00000000-0000-4000-8000-000000000002';
const env = {
  BOOK_KEEPER_OWNER_USER_ID: owner,
  SUPABASE_URL: 'https://supabase.example.test',
  SUPABASE_ANON_KEY: 'test-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  OPENAI_API_KEY: 'test-openai-key',
  GOOGLE_BOOKS_API_KEY: 'test-google-key'
};

function request(body: unknown, token: string | null = 'owner-session') {
  return new Request('http://localhost/function', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body)
  });
}

Deno.test('protected Edge Functions authorize, validate and enforce quotas before provider calls', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalServe = Deno.serve;
  const originalEnv = Object.fromEntries(Object.keys(env).map((name) => [name, Deno.env.get(name)]));
  const upstreamBodies: Record<string, unknown>[] = [];
  const quotas: { p_route: string; p_user_id: string }[] = [];
  let quota: boolean | null = true;
  let googleStatus = 200;
  let providerFailure = false;

  try {
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    Deno.serve = (() => undefined) as unknown as typeof Deno.serve;
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      switch (url.origin + url.pathname) {
        case `${env.SUPABASE_URL}/auth/v1/user`: {
          assert.equal(req.headers.get('apikey'), env.SUPABASE_ANON_KEY);
          switch (req.headers.get('Authorization')) {
            case 'Bearer owner-session': return Response.json({ id: owner });
            case 'Bearer other-session': return Response.json({ id: otherUser });
            case 'Bearer anonymous-session': return Response.json({ id: owner, is_anonymous: true });
            default: return Response.json(null, { status: 401 });
          }
        }
        case `${env.SUPABASE_URL}/rest/v1/rpc/consume_book_keeper_quota`:
          assert.equal(req.headers.get('Authorization'), `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`);
          quotas.push(await req.json());
          return Response.json(quota);
        case 'https://api.openai.com/v1/responses':
          upstreamBodies.push(await req.json());
          return Response.json({ object: 'response', output: [{ type: 'message', content: [{ type: 'output_text', text: 'Test answer' }] }] });
        case 'https://www.googleapis.com/books/v1/volumes':
          if (providerFailure) throw new Error(`Provider failed: ${url}`);
          assert.equal(url.searchParams.get('key'), env.GOOGLE_BOOKS_API_KEY);
          assert.equal(url.searchParams.get('q'), 'isbn:9780593230251');
          return Response.json({ items: [{ volumeInfo: { title: 'Test book' } }] }, { status: googleStatus });
        case 'https://openlibrary.org/isbn/9780593230251.json':
          return Response.json({ title: 'Fallback edition', authors: [{ key: '/authors/OL12A' }] });
        case 'https://openlibrary.org/authors/OL12A.json':
          return Response.json({ name: 'Fallback author' });
        default: throw new Error(`Unexpected upstream origin or path: ${url.origin}${url.pathname}`);
      }
    };

    const { handler: ask } = await import('../library-assistant/index.ts');
    const { handler: enrich } = await import('../ai-book-enrichment/index.ts');
    const { handler: lookup } = await import('../isbn-lookup/index.ts');

    await t.step('rejects signed-out, non-owner, anonymous and privileged keys on AI routes', async () => {
      assert.equal((await ask(new Request('http://localhost', { method: 'OPTIONS' }))).status, 204);
      assert.equal((await ask(new Request('http://localhost'))).status, 405);
      assert.equal((await ask(request({ question: 'Hi' }, null))).status, 401);
      assert.equal((await ask(request({ question: 'Hi' }, 'other-session'))).status, 403);
      assert.equal((await ask(request({ question: 'Hi' }, 'anonymous-session'))).status, 403);
      assert.equal((await enrich(request({ title: 'Book' }, env.SUPABASE_SERVICE_ROLE_KEY))).status, 401);
      assert.equal(quotas.length, 0);
      assert.equal(upstreamBodies.length, 0);
    });

    await t.step('rejects invalid JSON and oversized streaming bodies without charging quota', async () => {
      assert.equal((await ask(request({ question: true }))).status, 400);
      assert.equal((await ask(new Request('http://localhost', {
        method: 'POST', headers: { Authorization: 'Bearer owner-session' }, body: '['
      }))).status, 400);
      assert.equal((await enrich(request({ title: 'x'.repeat(33 * 1024) }))).status, 413);
      assert.equal(quotas.length, 0);
    });

    await t.step('fails closed when owner configuration or quota is unavailable', async () => {
      Deno.env.delete('BOOK_KEEPER_OWNER_USER_ID');
      try {
        assert.equal((await ask(request({ question: 'Hi' }))).status, 503);
      } finally {
        Deno.env.set('BOOK_KEEPER_OWNER_USER_ID', owner);
      }
      quota = null;
      assert.equal((await ask(request({ question: 'Hi' }))).status, 503);
      quota = false;
      assert.equal((await ask(request({ question: 'Hi' }))).status, 429);
      assert.equal(upstreamBodies.length, 0);
      quota = true;
    });

    await t.step('preserves assistant history and enrichment output for the owner', async () => {
      const chat = await ask(request({
        question: 'Which of those are unread?',
        history: [{ role: 'user', content: 'Show my Tamil books' }],
        books: [{ title: 'Test book', language: 'ta', status: 'unread', location_label: 'Study' }]
      }));
      assert.equal(chat.status, 200);
      assert.deepEqual(await chat.json(), { answer: 'Test answer' });
      assert.equal(chat.headers.get('Cache-Control'), 'no-store');
      const input = upstreamBodies[0].input as { content: string }[];
      const prompt = JSON.parse(input[0].content);
      assert.equal(prompt.recent_conversation[0].content, 'Show my Tamil books');
      assert.equal(prompt.books[0].location_label, 'Study');
      assert.equal(upstreamBodies[0].store, false);

      const book = await enrich(request({ title: 'Test book' }));
      assert.equal(book.status, 200);
      assert.deepEqual(await book.json(), { result: 'Test answer' });
      assert.equal(upstreamBodies[1].store, false);
    });

    await t.step('preserves ISBN lookup for owner and CSV importer and redacts provider errors', async () => {
      const isbn = { isbn: '978-0-593-23025-1' };
      assert.equal((await lookup(request(isbn, env.SUPABASE_ANON_KEY))).status, 401);
      const result = await lookup(request(isbn));
      assert.equal(result.status, 200);
      assert.equal((await result.json()).isbn_13, '9780593230251');
      googleStatus = 429;
      const fallback = await lookup(request(isbn, env.SUPABASE_SERVICE_ROLE_KEY));
      assert.equal(fallback.status, 200);
      assert.deepEqual((await fallback.json()).authors, ['Fallback author']);
      assert.deepEqual(quotas.at(-1), { p_route: 'isbn-lookup', p_user_id: owner });
      providerFailure = true;
      const failure = await lookup(request(isbn));
      assert.equal(failure.status, 502);
      assert(!((await failure.text()).includes(env.GOOGLE_BOOKS_API_KEY)));
    });
  } finally {
    globalThis.fetch = originalFetch;
    Deno.serve = originalServe;
    for (const [name, value] of Object.entries(originalEnv)) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});
