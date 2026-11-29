type Endpoint = 'ai-book-enrichment' | 'isbn-lookup' | 'library-assistant';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store'
};

export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requiredEnv(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new RequestError(503, 'This service is not configured.');
  return value;
}

async function authorize(req: Request, endpoint: Endpoint, url: string, serviceKey: string) {
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new RequestError(401, 'Sign in to continue.');
  const owner = requiredEnv('BOOK_KEEPER_OWNER_USER_ID').toLowerCase();
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(owner)) {
    throw new RequestError(503, 'This service is not configured.');
  }

  // The existing server-side CSV importer already holds this project credential.
  if (endpoint === 'isbn-lookup' && token === serviceKey) return owner;

  const auth = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: requiredEnv('SUPABASE_ANON_KEY'), Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000)
  });
  if (auth.status === 401 || auth.status === 403) throw new RequestError(401, 'Sign in to continue.');
  if (!auth.ok) throw new RequestError(503, 'Sign-in could not be verified. Try again.');

  const user = await auth.json();
  if (user?.id !== owner || user?.is_anonymous === true) {
    throw new RequestError(403, 'This service is only available to the library owner.');
  }
  return owner;
}

async function readJson(req: Request, maxBytes: number): Promise<unknown> {
  const tooLarge = () => new RequestError(413, 'The request is too large.');
  if (Number(req.headers.get('Content-Length')) > maxBytes) throw tooLarge();
  const reader = req.body?.getReader();
  if (!reader) throw new RequestError(400, 'Send a JSON request body.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw tooLarge();
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'Send a valid JSON request body.');
  } finally {
    reader.releaseLock();
  }
}

async function consumeQuota(url: string, serviceKey: string, endpoint: Endpoint, owner: string) {
  const response = await fetch(`${url}/rest/v1/rpc/consume_book_keeper_quota`, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_route: endpoint, p_user_id: owner }),
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new RequestError(503, 'Usage could not be verified. Try again.');
  const allowed = await response.json();
  if (allowed === false) throw new RequestError(429, 'Daily limit reached. Try again after midnight UTC.');
  if (allowed !== true) throw new RequestError(503, 'Usage could not be verified. Try again.');
}

export function protectedEndpoint<T>(
  endpoint: Endpoint,
  maxBytes: number,
  parse: (input: unknown) => T,
  execute: (input: T) => Promise<Response>
) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    try {
      const url = requiredEnv('SUPABASE_URL').replace(/\/$/, '');
      const key = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
      const owner = await authorize(req, endpoint, url, key);
      const input = parse(await readJson(req, maxBytes));
      await consumeQuota(url, key, endpoint, owner);
      return await execute(input);
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      // Upstream exceptions can include credentials or prompt data. Do not return or log them.
      console.error(`${endpoint}: request failed`);
      return json({ error: 'The service did not complete the request. Try again.' }, 502);
    }
  };
}
