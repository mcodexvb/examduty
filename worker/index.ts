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
    env.DB.prepare('CREATE TABLE IF NOT EXISTS doc_chunks (key TEXT NOT NULL, gen TEXT NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (key, gen, idx))'),
    // Activity log: when, what and the role are plain (for filtering); who, details, IP and device are encrypted.
    env.DB.prepare('CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL, role TEXT, data TEXT NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS activity_at ON activity (at)')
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


// ---------------------------------------------------------------- activity log

export type ActivityAction =
  | 'login' | 'login-denied' | 'logout' | 'visit'
  | 'roster-save' | 'roster-delete' | 'restore' | 'reset'
  | 'faculty-change' | 'settings-save' | 'users-change' | 'dontpairs-change'
  | 'print' | 'export';

/** Actions the browser may report itself (everything else is logged by the server). */
const CLIENT_ACTIONS: ActivityAction[] = ['visit', 'print', 'export'];
const KEEP_DAYS = 400;

const deviceOf = (ua: string) => {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
};

type Who = { email: string; name?: string; role?: Role | string };

const logActivity = async (env: Env, req: Request, who: Who | null, action: ActivityAction, detail?: Record<string, unknown>) => {
  try {
    await ensureSchema(env);
    const cf = (req as any).cf || {};
    const data = await encrypt(env, {
      email: who?.email || '',
      name: who?.name || '',
      detail: detail || {},
      ip: req.headers.get('cf-connecting-ip') || '',
      place: [cf.city, cf.country].filter(Boolean).join(', '),
      device: deviceOf(req.headers.get('user-agent') || '')
    });
    await env.DB.prepare('INSERT INTO activity (at, action, role, data) VALUES (?, ?, ?, ?)')
      .bind(new Date().toISOString(), action, who?.role || '', JSON.stringify(data)).run();
    if (Math.random() < 0.02) {
      const cutoff = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString();
      await env.DB.prepare('DELETE FROM activity WHERE at < ?').bind(cutoff).run();
    }
  } catch (error) {
    console.error('activity log failed', action, error); // never block the real request
  }
};

/** Which exam dates changed between two duty lists. */
const dutyDateChanges = (before: unknown, after: unknown) => {
  const index = (list: unknown) => {
    const m = new Map<string, string>();
    (Array.isArray(list) ? list : []).forEach((d: any) => { if (d?.date) m.set(String(d.date), JSON.stringify(d)); });
    return m;
  };
  const a = index(before), b = index(after);
  const changed: string[] = [], added: string[] = [], removed: string[] = [];
  b.forEach((v, k) => { if (!a.has(k)) added.push(k); else if (a.get(k) !== v) changed.push(k); });
  a.forEach((_v, k) => { if (!b.has(k)) removed.push(k); });
  return { added: added.sort(), changed: changed.sort(), removed: removed.sort() };
};

/** Faculty records changed in anything other than duty counts. */
const facultyRecordChanges = (before: unknown, after: unknown) => {
  const strip = (f: any) => { const { dutyCount, ...rest } = f || {}; return JSON.stringify(rest); };
  const a = new Map((Array.isArray(before) ? before : []).map((f: any) => [f?.id, strip(f)]));
  const b = new Map((Array.isArray(after) ? after : []).map((f: any) => [f?.id, strip(f)]));
  let added = 0, changed = 0, removed = 0;
  b.forEach((v, k) => { if (!a.has(k)) added += 1; else if (a.get(k) !== v) changed += 1; });
  a.forEach((_v, k) => { if (!b.has(k)) removed += 1; });
  return { added, changed, removed };
};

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
    if (!identity) {
      await logActivity(env, req, { email, name }, 'login-denied', { reason: 'not registered' });
      return json({ error: `${email} is not registered for this app. Please contact the exam office.` }, 403);
    }
    const token = await createToken(env, { email, name: name || identity.facultyName, role: identity.role, facultyId: identity.facultyId, via: 'google' });
    await logActivity(env, req, { email, name: name || identity.facultyName, role: identity.role }, 'login', { method: 'Google' });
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
    if (diff !== 0) {
      await logActivity(env, req, { email: 'admin password' }, 'login-denied', { reason: 'wrong password' });
      return json({ error: 'Invalid password.' }, 401);
    }
    const token = await createToken(env, { email: 'admin (password)', name: 'Admin', role: 'admin', via: 'password' });
    await logActivity(env, req, { email: 'admin (password)', name: 'Admin', role: 'admin' }, 'login', { method: 'password' });
    return json({ ok: true, role: 'admin' }, 200, { 'set-cookie': cookieHeader(req, token, 604800) });
  },

  'POST /api/logout': async (req, env) => {
    const user = await currentUser(req, env).catch(() => null);
    if (user) await logActivity(env, req, user, 'logout');
    return json({ ok: true }, 200, { 'set-cookie': cookieHeader(req, '', 0) });
  },

  'GET /api/session': async (req, env) => {
    const user = await currentUser(req, env);
    if (!user) return json({ error: 'Unauthorized' }, 401, { 'set-cookie': cookieHeader(req, '', 0) });
    const owner = user.via === 'google' && adminEmails(env).includes(normalizeEmail(user.email));
    return json({ email: user.email, name: user.name, role: user.role, roleLabel: ROLE_LABELS[user.role], facultyId: user.facultyId, permissions: PERMISSIONS[user.role], owner });
  },

  'GET /api/blob-backup': async (req, env) => {
    const { user, res } = await needPermission(req, env, 'viewAll');
    if (res) return res;
    const doc = await readDoc(env, KEYS.backup);
    if (!doc.data || typeof doc.data !== 'object') return json({ error: 'No backup found', _version: doc.version }, 404);
    const payload: any = { ...(doc.data as any), _version: doc.version };
    // Each role gets only the faculty fields it needs. Private notes never leave the Admin.
    if (!can(user!.role, 'editRoster')) payload.faculty = stripFields(payload.faculty, ['birthYear', 'birthDate', 'email', 'dutyNote', 'dutyRule', 'minGroupSize']);
    else if (!can(user!.role, 'manageFaculty')) payload.faculty = stripFields(payload.faculty, ['email', 'dutyNote']);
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
      const reason = typeof incoming._reason === 'string' ? incoming._reason : '';
      const dates = updated.includes('duties') ? dutyDateChanges(prev.duties, next.duties) : { added: [], changed: [], removed: [] };
      const fac = updated.includes('faculty') ? facultyRecordChanges(prev.faculty, next.faculty) : { added: 0, changed: 0, removed: 0 };
      if (reason === 'restore') {
        await logActivity(env, req, user, 'restore', { duties: Array.isArray(next.duties) ? next.duties.length : 0, faculty: Array.isArray(next.faculty) ? next.faculty.length : 0 });
      } else if (reason === 'reset-all' || reason === 'reset-date') {
        await logActivity(env, req, user, 'reset', { scope: reason === 'reset-all' ? 'all dates' : 'one date', dates: dates.removed.concat(dates.changed) });
      } else {
        if (dates.added.length || dates.changed.length) await logActivity(env, req, user, 'roster-save', { dates: dates.added.concat(dates.changed).sort(), new: dates.added.length });
        if (dates.removed.length) await logActivity(env, req, user, 'roster-delete', { dates: dates.removed });
        if (fac.added || fac.changed || fac.removed) await logActivity(env, req, user, 'faculty-change', { ...fac, import: reason === 'faculty-import' || undefined });
      }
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
    const { user, res } = await needPermission(req, env, 'manageSettings');
    if (res) return res;
    const settings = normalizeSettings(await req.json().catch(() => null));
    await writeDoc(env, KEYS.settings, settings);
    await logActivity(env, req, user, 'settings-save');
    return json({ ok: true, settings });
  },

  // Owner accounts (ADMIN_EMAILS) are never sent to the browser, so nobody can see who they are.
  'GET /api/users': async (req, env) => {
    const { user, res } = await needPermission(req, env, 'manageUsers');
    if (res) return res;
    const owners = adminEmails(env);
    const users = (await loadUsers(env)).filter(u => !owners.includes(u.email));
    return json({ users, youAreOwner: owners.includes(normalizeEmail(user!.email)), storageReady: Boolean(env.BACKUP_ENCRYPTION_KEY) });
  },

  'PUT /api/users': async (req, env) => {
    const { user, res } = await needPermission(req, env, 'manageUsers');
    if (res) return res;
    if (!env.BACKUP_ENCRYPTION_KEY) return json({ error: 'Set the BACKUP_ENCRYPTION_KEY secret before storing users.' }, 400);
    const owners = adminEmails(env);
    const before = await loadUsers(env);
    const users = normalizeUsers(((await req.json().catch(() => null)) as any)?.users).filter(u => !owners.includes(u.email));
    await writeDoc(env, KEYS.users, users, { requireEncryption: true });
    const was = new Map(before.map(u => [u.email, u.role]));
    const now = new Map(users.map(u => [u.email, u.role]));
    const added = users.filter(u => !was.has(u.email)).map(u => `${u.email} (${ROLE_LABELS[u.role]})`);
    const removed = before.filter(u => !now.has(u.email)).map(u => u.email);
    const roleChanged = users.filter(u => was.has(u.email) && was.get(u.email) !== u.role).map(u => `${u.email} → ${ROLE_LABELS[u.role]}`);
    if (added.length || removed.length || roleChanged.length) await logActivity(env, req, user, 'users-change', { added, removed, roleChanged });
    return json({ ok: true, users });
  },

  'GET /api/dont-pairs': async (req, env) => {
    const { res } = await needPermission(req, env, 'dontPairs');
    if (res) return res;
    const doc = await readDoc(env, KEYS.dontPairs);
    return json({ pairs: doc.data === undefined ? null : normalizeAvoidPairs(doc.data), updatedAt: doc.updatedAt, storageReady: Boolean(env.BACKUP_ENCRYPTION_KEY) });
  },

  'PUT /api/dont-pairs': async (req, env) => {
    const { user, res } = await needPermission(req, env, 'manageDontPairs');
    if (res) return res;
    if (!env.BACKUP_ENCRYPTION_KEY) return json({ ok: true, skipped: 'not_configured' });
    const pairs = normalizeAvoidPairs(((await req.json().catch(() => null)) as any)?.pairs);
    const before = normalizeAvoidPairs((await readDoc(env, KEYS.dontPairs)).data);
    await writeDoc(env, KEYS.dontPairs, pairs, { requireEncryption: true });
    if (JSON.stringify(before) !== JSON.stringify(pairs)) await logActivity(env, req, user, 'dontpairs-change', { pairs: pairs.length, was: before.length });
    return json({ ok: true, count: pairs.length });
  },

  // The browser reports visits, prints and downloads; the server logs everything else itself.
  'POST /api/activity': async (req, env) => {
    const user = await currentUser(req, env);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const body = (await req.json().catch(() => ({}))) as { action?: string; detail?: Record<string, unknown> };
    if (!body.action || !(CLIENT_ACTIONS as string[]).includes(body.action)) return json({ error: 'Unknown action' }, 400);
    const detail: Record<string, unknown> = {};
    Object.entries(body.detail && typeof body.detail === 'object' ? body.detail : {}).slice(0, 8).forEach(([k, v]) => {
      if (['string', 'number', 'boolean'].includes(typeof v)) detail[k.slice(0, 40)] = typeof v === 'string' ? v.slice(0, 200) : v;
    });
    await logActivity(env, req, user, body.action as ActivityAction, detail);
    return json({ ok: true });
  },

  // Owner only (an email in ADMIN_EMAILS, signed in with Google) — not other admins.
  // ?limit=100&before=<id>&action=<action>&q=<text>
  'GET /api/activity': async (req, env) => {
    const { user, res } = await needPermission(req, env, 'manageUsers');
    if (res) return res;
    if (user!.via !== 'google' || !adminEmails(env).includes(normalizeEmail(user!.email))) return json({ error: 'Only the owner can see the activity log.' }, 403);
    await ensureSchema(env);
    const url = new URL(req.url);
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 100));
    const before = Number(url.searchParams.get('before')) || 0;
    const action = url.searchParams.get('action') || '';
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const where: string[] = [];
    const args: unknown[] = [];
    if (before) { where.push('id < ?'); args.push(before); }
    if (action) { where.push('action = ?'); args.push(action); }
    // With a text search, read further back and filter after decrypting.
    const scan = q ? Math.min(5000, limit * 20) : limit;
    const rows = await env.DB.prepare(`SELECT id, at, action, role, data FROM activity ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`)
      .bind(...args, scan).all<any>();
    const items: any[] = [];
    let lastScanned = 0;
    for (const r of rows.results || []) {
      lastScanned = r.id;
      let d: any = {};
      try { d = (await decrypt(env, JSON.parse(r.data))) || {}; } catch { d = {}; }
      const item = { id: r.id, at: r.at, action: r.action, role: r.role, email: d.email || '', name: d.name || '', detail: d.detail || {}, ip: d.ip || '', place: d.place || '', device: d.device || '' };
      if (q && !`${item.email} ${item.name} ${JSON.stringify(item.detail)}`.toLowerCase().includes(q)) continue;
      items.push(item);
      if (items.length >= limit) break;
    }
    const more = items.length >= limit || (rows.results || []).length >= scan;
    return json({ items, next: more ? (items.length >= limit ? items[items.length - 1].id : lastScanned) : null });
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
