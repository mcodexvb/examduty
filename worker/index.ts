// Exam Duty Roster — API (runs as a Cloudflare Pages Function, see functions/api).
// Handles the /api routes; anything else is passed to the static pages (ASSETS).
// Data lives in D1.
// Uses only Web-standard APIs (fetch, Web Crypto) — no Node.js needed.

import { SignJWT, jwtVerify, createRemoteJWKSet } from 'jose';
import { can, isRole, normalizeEmail, normalizeUsers, PERMISSIONS, ROLE_LABELS, type AppUser, type Permission, type Role } from '../lib/roles';
import { normalizeSettings } from '../lib/settings';
import { dutiesForName } from '../lib/duty-stats';
import { getRoomInfo, setActiveRooms } from '../lib/rooms';
import { normalizeAvoidPairs } from '../lib/avoid-pairs';

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  AUTH_SECRET?: string;
  BACKUP_ENCRYPTION_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  ADMIN_EMAILS?: string;
  ADMIN_PASSWORD?: string;
  VIC_ADMIN_PASSWORD?: string;
  GOOGLE_JWKS_URL?: string; // tests only
}

// ---------------------------------------------------------------- helpers

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
  });

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// ---------------------------------------------------------------- encryption
// AES-256-GCM, key = SHA-256(BACKUP_ENCRYPTION_KEY). Same envelope as before:
// { mode: 'enc', payload: { iv, tag, data } } (all base64).

const aesKey = async (env: Env) => {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(env.BACKUP_ENCRYPTION_KEY || ''));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
};

const encrypt = async (env: Env, value: unknown) => {
  if (!env.BACKUP_ENCRYPTION_KEY) return { mode: 'plain', payload: value };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc.encode(JSON.stringify(value))));
  return { mode: 'enc', payload: { iv: b64(iv), tag: b64(out.slice(out.length - 16)), data: b64(out.slice(0, out.length - 16)) } };
};

const decrypt = async (env: Env, wrapped: any): Promise<unknown> => {
  if (!wrapped || typeof wrapped !== 'object' || !('mode' in wrapped)) return wrapped;
  if (wrapped.mode !== 'enc') return wrapped.payload;
  const p = wrapped.payload || {};
  if (!env.BACKUP_ENCRYPTION_KEY || !p.iv || !p.tag || !p.data) return undefined;
  const data = unb64(p.data);
  const tag = unb64(p.tag);
  const joined = new Uint8Array(data.length + tag.length);
  joined.set(data);
  joined.set(tag, data.length);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p.iv) }, await aesKey(env), joined);
  return JSON.parse(dec.decode(plain));
};

// ---------------------------------------------------------------- storage (D1)
// documents: one row per document (key, version). Content is stored in
// doc_chunks so a document can grow past D1's ~2 MB per-value limit.
// A write names the version it was based on; if someone saved in between,
// the write is refused (409) instead of silently overwriting their work.

const KEYS = { backup: 'backup', settings: 'settings', users: 'users', dontPairs: 'dontpairs' } as const;
const CHUNK = 500_000;
let schemaReady = false;

const ensureSchema = async (env: Env) => {
  if (schemaReady) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS documents (key TEXT PRIMARY KEY, gen TEXT NOT NULL, chunks INTEGER NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS doc_chunks (key TEXT NOT NULL, gen TEXT NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (key, gen, idx))')
  ]);
  schemaReady = true;
};

type Doc = { data: unknown; version: number; updatedAt?: string };

const readDoc = async (env: Env, key: string): Promise<Doc> => {
  await ensureSchema(env);
  const row = await env.DB.prepare('SELECT gen, chunks, version, updated_at FROM documents WHERE key = ?').bind(key).first<any>();
  if (!row) return { data: undefined, version: 0 };
  const parts = await env.DB.prepare('SELECT data FROM doc_chunks WHERE key = ? AND gen = ? ORDER BY idx').bind(key, row.gen).all<any>();
  try {
    const envelope = JSON.parse((parts.results || []).map((r: any) => r.data).join(''));
    return { data: await decrypt(env, envelope), version: row.version, updatedAt: row.updated_at };
  } catch (error) {
    console.error('read failed', key, error);
    return { data: undefined, version: row.version };
  }
};

class ConflictError extends Error {
  constructor(public current: number) { super('conflict'); }
}

const writeDoc = async (env: Env, key: string, data: unknown, opts: { expectedVersion?: number; requireEncryption?: boolean } = {}) => {
  if (opts.requireEncryption && !env.BACKUP_ENCRYPTION_KEY) throw new Error('BACKUP_ENCRYPTION_KEY is required to store this data');
  await ensureSchema(env);
  const now = new Date().toISOString();
  const body = JSON.stringify(await encrypt(env, data));
  const gen = crypto.randomUUID();
  const chunks: string[] = [];
  for (let i = 0; i < body.length; i += CHUNK) chunks.push(body.slice(i, i + CHUNK));
  if (chunks.length === 0) chunks.push('');

  // 1) write the new content under a fresh generation id (invisible to readers yet)
  await env.DB.batch(chunks.map((c, i) => env.DB.prepare('INSERT INTO doc_chunks (key, gen, idx, data) VALUES (?, ?, ?, ?)').bind(key, gen, i, c)));

  // 2) switch the document to it — only if nobody saved in between
  const current = await env.DB.prepare('SELECT version FROM documents WHERE key = ?').bind(key).first<any>();
  let ok: boolean;
  if (!current) {
    // first save of this document (fails if someone else created it a moment ago)
    const res = await env.DB.prepare('INSERT OR IGNORE INTO documents (key, gen, chunks, version, updated_at) VALUES (?, ?, ?, 1, ?)').bind(key, gen, chunks.length, now).run();
    ok = (res.meta.changes || 0) > 0;
  } else if (opts.expectedVersion !== undefined && opts.expectedVersion !== current.version) {
    ok = false;
  } else {
    const res = await env.DB.prepare('UPDATE documents SET gen = ?, chunks = ?, version = version + 1, updated_at = ? WHERE key = ? AND version = ?')
      .bind(gen, chunks.length, now, key, current.version).run();
    ok = (res.meta.changes || 0) > 0;
  }

  // 3) tidy up
  if (!ok) {
    await env.DB.prepare('DELETE FROM doc_chunks WHERE key = ? AND gen = ?').bind(key, gen).run();
    const latest = await env.DB.prepare('SELECT version FROM documents WHERE key = ?').bind(key).first<any>();
    throw new ConflictError(latest?.version || 0);
  }
  await env.DB.prepare('DELETE FROM doc_chunks WHERE key = ? AND gen <> ?').bind(key, gen).run();
  const after = await env.DB.prepare('SELECT version FROM documents WHERE key = ?').bind(key).first<any>();
  return { version: after?.version as number, updatedAt: now };
};

// ---------------------------------------------------------------- sessions

const AUTH_COOKIE = 'vic_auth';
const ISSUER = 'vic-duty-roster';
const AUDIENCE = 'vic-duty-roster-app';

type Session = { email: string; name?: string; role: Role; facultyId?: string; via: 'google' | 'password' };

const secretKey = (env: Env) => {
  if (!env.AUTH_SECRET) throw new Error('AUTH_SECRET is not configured');
  return enc.encode(env.AUTH_SECRET);
};

const createToken = (env: Env, s: Session) =>
  new SignJWT({ ...s }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setIssuer(ISSUER).setAudience(AUDIENCE).setExpirationTime('7d').sign(secretKey(env));

const verifyToken = async (env: Env, token: string): Promise<Session | null> => {
  try {
    const { payload } = await jwtVerify(token, secretKey(env), { issuer: ISSUER, audience: AUDIENCE });
    if (!isRole(payload.role) || typeof payload.email !== 'string') return null;
    return {
      email: payload.email,
      name: typeof payload.name === 'string' ? payload.name : undefined,
      role: payload.role,
      facultyId: typeof payload.facultyId === 'string' ? payload.facultyId : undefined,
      via: payload.via === 'password' ? 'password' : 'google'
    };
  } catch {
    return null;
  }
};

const isLocal = (req: Request) => ['localhost', '127.0.0.1'].includes(new URL(req.url).hostname);
const cookieHeader = (req: Request, value: string, maxAge: number) =>
  `${AUTH_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${isLocal(req) ? '' : '; Secure'}`;

const readCookie = (req: Request) =>
  (req.headers.get('cookie') || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${AUTH_COOKIE}=`))?.slice(AUTH_COOKIE.length + 1);

const adminEmails = (env: Env) => (env.ADMIN_EMAILS || '').split(',').map(normalizeEmail).filter(Boolean);
const loadUsers = async (env: Env): Promise<AppUser[]> => normalizeUsers((await readDoc(env, KEYS.users)).data);

/** Role for a verified email, from ADMIN_EMAILS, the users list, or the faculty list (teacher). */
const resolveIdentity = async (env: Env, rawEmail: string) => {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const [users, backup] = await Promise.all([loadUsers(env), readDoc(env, KEYS.backup)]);
  const faculty: any[] = Array.isArray((backup.data as any)?.faculty) ? (backup.data as any).faculty : [];
  const fac = faculty.find(f => normalizeEmail(f?.email) === email && !f?.retired);
  const base = { facultyId: fac?.id as string | undefined, facultyName: fac?.name as string | undefined };
  if (adminEmails(env).includes(email)) return { role: 'admin' as Role, ...base };
  const user = users.find(u => u.email === email);
  if (user) return { role: user.role as Role, ...base };
  if (fac) return { role: 'teacher' as Role, ...base };
  return null;
};

/** Signed-in person with an up-to-date role (re-checked on every call). */
const currentUser = async (req: Request, env: Env): Promise<Session | null> => {
  const token = readCookie(req);
  const session = token ? await verifyToken(env, token) : null;
  if (!session) return null;
  if (session.via === 'password') return session;
  const fresh = await resolveIdentity(env, session.email);
  return fresh ? { ...session, role: fresh.role, facultyId: fresh.facultyId } : null;
};

const needPermission = async (req: Request, env: Env, permission: Permission) => {
  const user = await currentUser(req, env);
  if (!user) return { user: null, res: json({ error: 'Please sign in again.' }, 401) };
  if (!can(user.role, permission)) return { user, res: json({ error: 'Your role does not allow this.' }, 403) };
  return { user, res: null as Response | null };
};

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

// ---------------------------------------------------------------- routes

const stripFields = (faculty: unknown, fields: string[]) =>
  Array.isArray(faculty) ? faculty.map((f: any) => { const c = { ...(f || {}) }; fields.forEach(k => delete c[k]); return c; }) : faculty;

const routes: Record<string, (req: Request, env: Env) => Promise<Response>> = {
  'GET /api/auth/config': async (_req, env) => {
    const settings = normalizeSettings((await readDoc(env, KEYS.settings)).data);
    return json({
      googleClientId: env.GOOGLE_CLIENT_ID || '',
      passwordLoginEnabled: Boolean(env.ADMIN_PASSWORD || env.VIC_ADMIN_PASSWORD),
      collegeName: settings.college.name,
      shortName: settings.college.shortName
    });
  },

  'POST /api/auth/google': async (req, env) => {
    if (!env.GOOGLE_CLIENT_ID || !env.AUTH_SECRET) return json({ error: 'Google sign-in is not configured on this server.' }, 500);
    const { credential } = (await req.json().catch(() => ({}))) as { credential?: string };
    if (!credential) return json({ error: 'Missing Google credential.' }, 400);
    let email = '';
    let name: string | undefined;
    try {
      jwks = jwks || createRemoteJWKSet(new URL(env.GOOGLE_JWKS_URL || 'https://www.googleapis.com/oauth2/v3/certs'));
      const { payload } = await jwtVerify(credential, jwks, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: env.GOOGLE_CLIENT_ID });
      if (payload.email_verified !== true || typeof payload.email !== 'string') return json({ error: 'Your Google email is not verified.' }, 401);
      email = payload.email.toLowerCase();
      name = typeof payload.name === 'string' ? payload.name : undefined;
    } catch {
      return json({ error: 'Google sign-in could not be verified. Please try again.' }, 401);
    }
    const identity = await resolveIdentity(env, email);
    if (!identity) return json({ error: `${email} is not registered. Ask the admin to add you (or to put this email on your faculty record).` }, 403);
    const token = await createToken(env, { email, name: name || identity.facultyName, role: identity.role, facultyId: identity.facultyId, via: 'google' });
    return json({ ok: true, role: identity.role, roleLabel: ROLE_LABELS[identity.role] }, 200, { 'set-cookie': cookieHeader(req, token, 604800) });
  },

  'POST /api/login': async (req, env) => {
    const expected = env.ADMIN_PASSWORD || env.VIC_ADMIN_PASSWORD || '';
    if (!expected || !env.AUTH_SECRET) return json({ error: 'Password sign-in is turned off.' }, 403);
    const { password } = (await req.json().catch(() => ({}))) as { password?: string };
    // constant-time comparison of SHA-256 digests
    const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(String(password || ''))), crypto.subtle.digest('SHA-256', enc.encode(expected))]);
    const x = new Uint8Array(a), y = new Uint8Array(b);
    let diff = 0;
    for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
    if (diff !== 0) return json({ error: 'Invalid password.' }, 401);
    const token = await createToken(env, { email: 'admin (password)', name: 'Admin', role: 'admin', via: 'password' });
    return json({ ok: true, role: 'admin' }, 200, { 'set-cookie': cookieHeader(req, token, 604800) });
  },

  'POST /api/logout': async req => json({ ok: true }, 200, { 'set-cookie': cookieHeader(req, '', 0) }),

  'GET /api/session': async (req, env) => {
    const user = await currentUser(req, env);
    if (!user) return json({ error: 'Unauthorized' }, 401, { 'set-cookie': cookieHeader(req, '', 0) });
    return json({ email: user.email, name: user.name, role: user.role, roleLabel: ROLE_LABELS[user.role], facultyId: user.facultyId, permissions: PERMISSIONS[user.role] });
  },

  'GET /api/blob-backup': async (req, env) => {
    const { user, res } = await needPermission(req, env, 'viewAll');
    if (res) return res;
    const doc = await readDoc(env, KEYS.backup);
    if (!doc.data || typeof doc.data !== 'object') return json({ error: 'No backup found', _version: doc.version }, 404);
    const payload: any = { ...(doc.data as any), _version: doc.version };
    if (!can(user!.role, 'editRoster')) payload.faculty = stripFields(payload.faculty, ['birthYear', 'email']);
    else if (!can(user!.role, 'manageFaculty')) payload.faculty = stripFields(payload.faculty, ['email']);
    return json(payload);
  },

  'PUT /api/blob-backup': async (req, env) => {
    const { user, res } = await needPermission(req, env, 'editRoster');
    if (res) return res;
    const incoming = (await req.json().catch(() => null)) as any;
    if (!incoming || typeof incoming !== 'object') return json({ error: 'Bad request' }, 400);
    const current = await readDoc(env, KEYS.backup);
    const base = typeof incoming._baseVersion === 'number' ? incoming._baseVersion : undefined;
    if (base !== undefined && base !== current.version) return json({ error: 'conflict', version: current.version }, 409);
    const prev = (current.data || {}) as any;
    const next: any = { ...prev };
    const updated: string[] = [];
    (['duties', 'history', 'faculty'] as const).forEach(k => {
      if (k in incoming) { next[k] = incoming[k]; updated.push(k); }
    });
    if (!updated.length) return json({ error: 'No backup section provided' }, 400);
    // Only Admin may change faculty records; others may change duty counts and leave only.
    if (updated.includes('faculty') && !can(user!.role, 'manageFaculty')) {
      const serverFaculty: any[] = Array.isArray(prev.faculty) ? prev.faculty : [];
      const mine = new Map((Array.isArray(incoming.faculty) ? incoming.faculty : []).map((f: any) => [f?.id, f]));
      next.faculty = serverFaculty.map(f => {
        const m: any = mine.get(f.id);
        return m ? { ...f, dutyCount: m.dutyCount, unavailable: m.unavailable } : f;
      });
    }
    if (incoming._meta && typeof incoming._meta === 'object') next._meta = incoming._meta;
    try {
      const w = await writeDoc(env, KEYS.backup, next, { expectedVersion: current.version });
      return json({ ok: true, updatedSections: updated, version: w.version });
    } catch (e) {
      if (e instanceof ConflictError) return json({ error: 'conflict', version: e.current }, 409);
      throw e;
    }
  },

  'GET /api/settings': async (req, env) => {
    if (!(await currentUser(req, env))) return json({ error: 'Unauthorized' }, 401);
    const doc = await readDoc(env, KEYS.settings);
    return json({ settings: doc.data ? normalizeSettings(doc.data) : null, updatedAt: doc.updatedAt, stored: Boolean(doc.data) });
  },

  'PUT /api/settings': async (req, env) => {
    const { res } = await needPermission(req, env, 'manageSettings');
    if (res) return res;
    const settings = normalizeSettings(await req.json().catch(() => null));
    await writeDoc(env, KEYS.settings, settings);
    return json({ ok: true, settings });
  },

  'GET /api/users': async (req, env) => {
    const { res } = await needPermission(req, env, 'manageUsers');
    if (res) return res;
    return json({ users: await loadUsers(env), adminEmails: adminEmails(env), storageReady: Boolean(env.BACKUP_ENCRYPTION_KEY) });
  },

  'PUT /api/users': async (req, env) => {
    const { res } = await needPermission(req, env, 'manageUsers');
    if (res) return res;
    if (!env.BACKUP_ENCRYPTION_KEY) return json({ error: 'Set the BACKUP_ENCRYPTION_KEY secret before storing users.' }, 400);
    const users = normalizeUsers(((await req.json().catch(() => null)) as any)?.users);
    await writeDoc(env, KEYS.users, users, { requireEncryption: true });
    return json({ ok: true, users });
  },

  'GET /api/dont-pairs': async (req, env) => {
    const { res } = await needPermission(req, env, 'dontPairs');
    if (res) return res;
    const doc = await readDoc(env, KEYS.dontPairs);
    return json({ pairs: doc.data === undefined ? null : normalizeAvoidPairs(doc.data), updatedAt: doc.updatedAt, storageReady: Boolean(env.BACKUP_ENCRYPTION_KEY) });
  },

  'PUT /api/dont-pairs': async (req, env) => {
    const { res } = await needPermission(req, env, 'dontPairs');
    if (res) return res;
    if (!env.BACKUP_ENCRYPTION_KEY) return json({ ok: true, skipped: 'not_configured' });
    const pairs = normalizeAvoidPairs(((await req.json().catch(() => null)) as any)?.pairs);
    await writeDoc(env, KEYS.dontPairs, pairs, { requireEncryption: true });
    return json({ ok: true, count: pairs.length });
  },

  'GET /api/my-duties': async (req, env) => {
    const { user, res } = await needPermission(req, env, 'ownDuties');
    if (res) return res;
    const [backup, settingsDoc] = await Promise.all([readDoc(env, KEYS.backup), readDoc(env, KEYS.settings)]);
    const settings = normalizeSettings(settingsDoc.data);
    const data = (backup.data || {}) as any;
    const faculty = (Array.isArray(data.faculty) ? data.faculty : []).find((f: any) => f?.id === user!.facultyId);
    if (!faculty) return json({ linked: false, college: settings.college, email: user!.email });
    setActiveRooms(settings.rooms);
    const duties = dutiesForName(Array.isArray(data.duties) ? data.duties : [], faculty.name).map(d => {
      const rate = d.role === 'supervisor' ? settings.remuneration.supervisorRatePerHour : settings.remuneration.invigilatorRatePerHour;
      return {
        ...d,
        shiftName: d.shift === 1 ? settings.shifts.shift1.name : settings.shifts.shift2.name,
        floor: d.roomNo ? getRoomInfo(d.roomNo)?.floor : undefined,
        amount: Number((d.hours * (rate || 0)).toFixed(2))
      };
    });
    return json({
      linked: true,
      college: settings.college,
      currency: settings.remuneration.currency,
      ratesSet: Boolean(settings.remuneration.invigilatorRatePerHour || settings.remuneration.supervisorRatePerHour),
      faculty: { name: faculty.name, department: faculty.department, designation: faculty.designation },
      duties
    });
  }
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      const handler = routes[`${req.method} ${url.pathname.replace(/\/+$/, '')}`];
      if (!handler) return json({ error: 'Not found' }, 404);
      try {
        return await handler(req, env);
      } catch (error) {
        console.error(url.pathname, error);
        return json({ error: 'Server error' }, 500);
      }
    }
    return env.ASSETS.fetch(req);
  }
} satisfies ExportedHandler<Env>;
