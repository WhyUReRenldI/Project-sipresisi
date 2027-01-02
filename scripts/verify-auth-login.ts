/**
 * Cek login: pemetaan username -> alamat internal, lalu masuk ke Supabase Auth
 * lokal dengan akun yang dibuat dari hash bcrypt lama.
 *
 * Jalankan: npm run verify:auth-login   (butuh Docker + Supabase CLI)
 */
import { loginToAuthEmail } from '../src/lib/loginEmail';

let failures = 0;
const check = (name: string, ok: boolean, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
};
const eq = (input: string, want: string) => {
  const got = loginToAuthEmail(input);
  check(`alamat untuk ${JSON.stringify(input)}`, got === want, got);
};
const throws = (name: string, input: string) => {
  try {
    check(name, false, loginToAuthEmail(input));
  } catch {
    check(name, true);
  }
};

eq(' Admin1 ', 'admin1@login.sipresisi.com');
eq('budi santoso', 'budi_20santoso@login.sipresisi.com');
eq('a_b', 'a_5fb@login.sipresisi.com');
eq('x@polri.go.id', 'x_40polri.go.id@login.sipresisi.com');
eq('.a..b.', '_2ea_2e_2eb_2e@login.sipresisi.com');
eq('é', '_c3_a9@login.sipresisi.com');
throws('username kosong ditolak', '  ');
throws('username terlalu panjang ditolak', 'a'.repeat(65));

const { ensureStack, resetDb, sql, anonClient, serviceClient } = await import('./auth-test-stack');
await ensureStack();
await resetDb('old');
const hash = sql(`select extensions.crypt('abc', extensions.gen_salt('bf'))`);
const email = loginToAuthEmail('Budi Santoso');
const made = await serviceClient().auth.admin.createUser({ email, password_hash: hash, email_confirm: true });
check('akun dibuat dari hash lama', !made.error, made.error?.message);
const good = await anonClient().auth.signInWithPassword({ email, password: 'abc' });
check('password lama dapat dipakai', !!good.data.session, good.error?.message);
const bad = await anonClient().auth.signInWithPassword({ email, password: 'abcd' });
check('password salah ditolak', !!bad.error && !bad.data.session, bad.error?.message);
const up = await anonClient().auth.signUp({ email: loginToAuthEmail('tamu'), password: 'password123' });
check('daftar sendiri ditolak', !!up.error && !up.data.user, up.error?.message);
const anon = await anonClient().auth.signInAnonymously();
check('masuk anonim ditolak', !!anon.error && !anon.data.user, anon.error?.message);

console.log(failures ? `\n${failures} TES GAGAL` : '\nSEMUA TES LULUS');
process.exit(failures ? 1 : 0);
