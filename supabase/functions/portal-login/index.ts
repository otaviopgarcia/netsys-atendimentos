const hostedOrigin = 'https://otaviopgarcia.github.io';
const localOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/;
const genericFailure = { error: 'Não foi possível entrar.' };
const maxBodyBytes = 4096;

async function readCredentials(req: Request) {
  const stream = req.body?.getReader();
  if (!stream) throw new Error('Empty body');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let content = '';
  while (true) {
    const { done, value } = await stream.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBodyBytes) {
      await stream.cancel();
      throw new Error('Body too large');
    }
    content += decoder.decode(value, { stream: true });
  }
  return JSON.parse(content + decoder.decode());
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  const reply = (status: number, body = genericFailure) => Response.json(body, { status, headers });

  if (origin && origin !== hostedOrigin && !localOrigin.test(origin)) return reply(403);
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply(405);

  let input;
  try {
    input = await readCredentials(req);
  } catch {
    return reply(400);
  }

  const login = typeof input?.username === 'string' ? input.username.trim().toLowerCase() : '';
  const password = input?.password;
  if (!/^[a-z][a-z0-9._-]{1,31}$/.test(login) || typeof password !== 'string' ||
      password.length < 1 || password.length > 1024) {
    return reply(400);
  }

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const resolutionKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default
      ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const authKey = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}').default
      ?? Deno.env.get('SUPABASE_ANON_KEY');
    if (!url || !resolutionKey || !authKey) return reply(503);
    const resolution = await fetch(url + '/rest/v1/rpc/resolve_portal_login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: resolutionKey,
        ...(resolutionKey.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + resolutionKey }),
      },
      body: JSON.stringify({ p_login: login }),
    });
    if (!resolution.ok) return reply(503);
    const resolvedEmail = await resolution.json();
    const email = typeof resolvedEmail === 'string' && resolvedEmail ? resolvedEmail : null;

    const auth = await fetch(url + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: authKey },
      body: JSON.stringify({ email: email ?? 'portal-user-unavailable@invalid.example', password }),
    });
    if (auth.status === 429) return reply(429);
    if (auth.status >= 500) return reply(503);
    if (!auth.ok || !email) return reply(401);
    const session = await auth.json();
    if (!session.access_token || !session.refresh_token) return reply(503);

    return Response.json({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    }, { headers });
  } catch {
    return reply(503);
  }
});
