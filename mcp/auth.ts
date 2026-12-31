/** Google sign-in for the MCP server: a "Desktop app" OAuth client and a stored refresh token. */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DIR = join(homedir(), '.config', 'planisteps');
/** The JSON downloaded from the Google Cloud console. */
const CLIENT_FILE = join(DIR, 'client.json');
const TOKEN_FILE = join(DIR, 'token.json');
const SCOPE = 'https://www.googleapis.com/auth/calendar';
const LOGIN = 'run "npm run mcp:login" in the Planisteps folder';

interface Client {
  client_id: string;
  client_secret?: string;
}

async function readClient(): Promise<Client> {
  const raw = await readFile(CLIENT_FILE, 'utf8').catch(() => {
    throw new Error(`Missing ${CLIENT_FILE}: download the JSON of your "Desktop app" OAuth client there.`);
  });
  const client = JSON.parse(raw).installed;
  if (!client?.client_id) throw new Error(`${CLIENT_FILE} is not a "Desktop app" OAuth client.`);
  return client;
}

async function requestToken(client: Client, params: Record<string, string>) {
  const body = new URLSearchParams({
    client_id: client.client_id,
    ...(client.client_secret && { client_secret: client.client_secret }),
    ...params,
  });
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body });
  const json: any = await res.json();
  if (!res.ok) {
    const reason = json.error_description ?? json.error;
    throw new Error(json.error === 'invalid_grant' ? `Sign-in expired (${reason}): ${LOGIN}.` : reason);
  }
  return json;
}

let cached: { token: string; expiresAt: number } | undefined;

export async function accessToken(): Promise<string> {
  if (cached && Date.now() < cached.expiresAt) return cached.token;
  const stored = await readFile(TOKEN_FILE, 'utf8').catch(() => {
    throw new Error(`Not signed in: ${LOGIN}.`);
  });
  const { refresh_token } = JSON.parse(stored);
  const json = await requestToken(await readClient(), { grant_type: 'refresh_token', refresh_token });
  cached = { token: json.access_token, expiresAt: Date.now() + (json.expires_in - 60) * 1000 };
  return cached.token;
}

/** Opens a one-time local server that Google redirects to, then stores the refresh token. */
export async function login(): Promise<void> {
  const client = await readClient();
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(16).toString('base64url');
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
  }).toString();
  console.log(`Open this address in your browser:\n\n${url}\n`);

  const code = await new Promise<string>((resolve, reject) => {
    server.on('request', (req, res) => {
      const params = new URL(req.url!, redirectUri).searchParams;
      // Anything else, such as the favicon, is not Google's answer.
      if (params.get('state') !== state) return void res.writeHead(404).end();
      const code = params.get('code');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' });
      res.end(code ? 'Signed in. You can close this page.' : 'Sign-in cancelled.');
      code ? resolve(code) : reject(new Error(params.get('error') ?? 'Sign-in cancelled.'));
    });
  }).finally(() => server.close());

  const json = await requestToken(client, {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
  });
  // Users can untick permissions on the consent screen.
  if (!json.scope?.split(' ').includes(SCOPE)) throw new Error('Please allow Calendar access.');
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  await writeFile(TOKEN_FILE, JSON.stringify({ refresh_token: json.refresh_token }), { mode: 0o600 });
  console.log(`Signed in. Token saved in ${TOKEN_FILE}`);
}
