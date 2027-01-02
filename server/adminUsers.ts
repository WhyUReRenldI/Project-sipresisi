import { randomUUID } from 'node:crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import { loginToAuthEmail, normalizeLogin } from '../src/lib/loginEmail';
import { isEmailTaken, removeLeftoverAccount } from './authAccounts';

/**
 * Endpoint pengelolaan akun, khusus ADMIN. Inilah satu-satunya jalan untuk
 * mengubah akun dan password: browser tidak punya izin menulis tabel users.
 */

const MIN_PASSWORD = 8;
/** Batas bcrypt; sisanya akan diabaikan diam-diam. */
const MAX_PASSWORD_BYTES = 72;
const LEFTOVER_AGE_MS = 60_000;
const PROFILE_COLUMNS = ['name', 'email', 'role', 'nrp', 'department'] as const;

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type Row = Record<string, any>;

const toUser = (row: Row) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  nrp: row.nrp ?? undefined,
  department: row.department ?? undefined,
  avatar: row.avatar ?? undefined,
});

/** Ambil hanya kolom yang dikenal; kolom yang tidak dikirim tidak ikut. */
function readProfile(body: Row): Row {
  const out: Row = {};
  for (const key of PROFILE_COLUMNS) {
    const value = body[key];
    if (value === undefined) continue;
    if (value !== null && typeof value !== 'string') throw new HttpError(400, `Isian ${key} tidak valid.`);
    out[key] = value?.trim() || null;
  }
  if ('name' in out && !out.name) throw new HttpError(400, 'Nama wajib diisi.');
  if ('email' in out && !out.email) throw new HttpError(400, 'Username wajib diisi.');
  if ('role' in out && !['ADMIN', 'USER'].includes(out.role)) throw new HttpError(400, 'Role tidak dikenal.');
  return out;
}

function readPassword(body: Row): string | undefined {
  const password = body.password;
  if (password === undefined || password === null || password === '') return undefined;
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new HttpError(400, `Password minimal ${MIN_PASSWORD} karakter.`);
  }
  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) throw new HttpError(400, 'Password terlalu panjang.');
  return password;
}

function authEmail(login: string): string {
  try {
    return loginToAuthEmail(login);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

/** Terjemahkan penolakan database menjadi jawaban yang bisa dibaca admin. */
function dbError(error: { code?: string; message: string }): Error {
  if (error.code === '23505') return new HttpError(409, 'Username sudah dipakai.');
  if (error.code === '23514' && /admin terakhir/i.test(error.message)) return new HttpError(409, error.message);
  return new Error(`database: ${error.code ?? ''} ${error.message}`);
}

const authFailure = (action: string, error: { code?: string; message: string }): HttpError => {
  if (isEmailTaken(error)) return new HttpError(409, 'Username sudah dipakai.');
  if (error.code === 'weak_password') return new HttpError(400, 'Password terlalu lemah.');
  console.error(`[admin-users] ${action}:`, error.code ?? '', error.message);
  if (isAuthRetryableFetchError(error)) {
    return new HttpError(502, 'Layanan login tidak menjawab. Periksa data user ini, lalu simpan sekali lagi.');
  }
  return new HttpError(502, 'Layanan login gagal memproses permintaan. Tidak ada perubahan yang disimpan.');
};

export function createAdminUsersRouter(opts: { url: string; serviceKey: string }): Router {
  const router = express.Router();
  if (!opts.url || !opts.serviceKey) {
    router.use((_req, res) => {
      res.status(503).json({ error: 'Pengelolaan user belum dikonfigurasi di server.' });
    });
    return router;
  }

  const service: SupabaseClient = createClient(opts.url, opts.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const requireAdmin = async (req: Request) => {
    const token = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new HttpError(401, 'Silakan masuk kembali.');
    const { data, error } = await service.auth.getUser(token);
    if (error && isAuthRetryableFetchError(error)) throw new HttpError(503, 'Layanan login sedang tidak dapat dihubungi.');
    if (error || !data.user) throw new HttpError(401, 'Silakan masuk kembali.');
    const profile = await service.from('users').select('role').eq('auth_id', data.user.id).maybeSingle();
    if (profile.error) throw dbError(profile.error);
    if (String(profile.data?.role).toUpperCase() !== 'ADMIN') {
      throw new HttpError(403, 'Hanya ADMIN yang dapat mengelola user.');
    }
  };

  const findUser = async (id: string): Promise<Row> => {
    const { data, error } = await service.from('users').select('*').eq('id', id).maybeSingle();
    if (error) throw dbError(error);
    if (!data) throw new HttpError(404, 'User tidak ditemukan.');
    return data;
  };

  const requireFreeLogin = async (login: string, exceptId?: string) => {
    const { data, error } = await service.from('users').select('id,email');
    if (error) throw dbError(error);
    if (data.some((u) => u.id !== exceptId && normalizeLogin(u.email) === normalizeLogin(login))) {
      throw new HttpError(409, 'Username sudah dipakai.');
    }
  };

  const createAccount = async (email: string, password: string): Promise<string> => {
    const create = () => service.auth.admin.createUser({ email, password, email_confirm: true });
    let { data, error } = await create();
    if (error && isEmailTaken(error) && (await removeLeftoverAccount(service, email, LEFTOVER_AGE_MS))) {
      ({ data, error } = await create());
    }
    if (error) throw authFailure('buat akun', error);
    return data.user!.id;
  };

  const removeAccount = async (authId: string) => {
    const { error } = await service.auth.admin.deleteUser(authId);
    if (error) console.error('[admin-users] akun Auth tersisa:', authId, error.message);
  };

  /** Kembalikan baris lama setelah langkah kedua gagal, lalu lempar error-nya. */
  const undo = async (restore: PromiseLike<{ error: any }>, cause: Error): Promise<never> => {
    const { error } = await restore;
    if (error) {
      console.error('[admin-users] profil gagal dikembalikan:', error.code ?? '', error.message);
      throw new HttpError(500, 'Perubahan hanya tersimpan sebagian. Periksa kembali data user ini.');
    }
    throw cause;
  };

  const handle =
    (run: (req: Request, res: Response) => Promise<void>) =>
    async (req: Request, res: Response): Promise<void> => {
      try {
        await requireAdmin(req);
        await run(req, res);
      } catch (e) {
        if (e instanceof HttpError) {
          res.status(e.status).json({ error: e.message });
          return;
        }
        // Isi permintaan (password) tidak pernah dicatat.
        console.error('[admin-users]', req.method, (e as Error)?.message);
        res.status(500).json({ error: 'Terjadi kesalahan di server.' });
      }
    };

  router.use(express.json({ limit: '100kb' }));
  router.use((_err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(400).json({ error: 'Permintaan tidak valid.' });
  });

  router.post('/', handle(async (req, res) => {
    const body = req.body ?? {};
    const profile = { name: null, email: null, role: null, ...readProfile(body) } as Row;
    readProfile(profile);
    const password = readPassword(body);
    if (!password) throw new HttpError(400, `Password minimal ${MIN_PASSWORD} karakter.`);
    const email = authEmail(profile.email);
    await requireFreeLogin(profile.email);

    const authId = await createAccount(email, password);
    const { data, error } = await service
      .from('users')
      .insert({ ...profile, id: `usr_${randomUUID()}`, auth_id: authId })
      .select('*')
      .single();
    if (error) {
      await removeAccount(authId);
      throw dbError(error);
    }
    res.status(201).json({ user: toUser(data) });
  }));

  router.patch('/:id', handle(async (req, res) => {
    const body = req.body ?? {};
    const profile = readProfile(body);
    const password = readPassword(body);
    const saved = await findUser(req.params.id);
    const email = authEmail(profile.email ?? saved.email);
    const renamed = normalizeLogin(profile.email ?? saved.email) !== normalizeLogin(saved.email);
    if (renamed) await requireFreeLogin(profile.email, saved.id);

    let current = saved;
    if (Object.keys(profile).length > 0) {
      const { data, error } = await service.from('users').update(profile).eq('id', saved.id).select('*').maybeSingle();
      if (error) throw dbError(error);
      if (!data) throw new HttpError(404, 'User tidak ditemukan.');
      current = data;
    }
    const restore = () =>
      service.from('users').update(Object.fromEntries(PROFILE_COLUMNS.map((k) => [k, saved[k]]))).eq('id', saved.id);

    // Alamat selalu ikut dikirim, bukan hanya saat berubah: bila jawaban Auth
    // pernah hilang di tengah jalan, menyimpan lagi menyamakan keduanya.
    if (saved.auth_id && (profile.email || password)) {
      const { error } = await service.auth.admin.updateUserById(saved.auth_id, {
        email,
        email_confirm: true,
        ...(password ? { password } : {}),
      });
      if (error) await undo(restore(), authFailure('ubah akun', error));
    } else if (!saved.auth_id && password) {
      // Profil lama yang belum punya akun masuk.
      let authId = '';
      try {
        authId = await createAccount(email, password);
      } catch (e) {
        await undo(restore(), e as Error);
      }
      const { error } = await service.from('users').update({ auth_id: authId }).eq('id', saved.id);
      if (error) {
        await removeAccount(authId);
        await undo(restore(), dbError(error));
      }
    }
    res.json({ user: toUser(current) });
  }));

  router.delete('/:id', handle(async (req, res) => {
    const saved = await findUser(req.params.id);
    const { error } = await service.from('users').delete().eq('id', saved.id);
    if (error) throw dbError(error);
    if (saved.auth_id) {
      const removed = await service.auth.admin.deleteUser(saved.auth_id);
      if (removed.error && removed.error.code !== 'user_not_found') {
        await undo(service.from('users').insert(saved), authFailure('hapus akun', removed.error));
      }
    }
    res.json({ ok: true });
  }));

  return router;
}
