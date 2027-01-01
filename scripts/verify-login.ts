/**
 * Login sungguhan untuk skrip verify-* yang memakai store. Butuh:
 *   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VERIFY_LOGIN, VERIFY_PASSWORD
 */
const need = (name: string): string => {
  const value = process.env[name];
  if (value) return value;
  console.error(
    `BERHENTI: ${name} belum diisi. Skrip ini butuh VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VERIFY_LOGIN, dan VERIFY_PASSWORD.`
  );
  process.exit(1);
};

/** `writes`: skrip menulis data uji, jadi hanya boleh ke Supabase lokal. */
export function verifyEnv(opts: { writes: boolean }) {
  const env = {
    url: need('VITE_SUPABASE_URL').replace(/\/+$/, ''),
    key: need('VITE_SUPABASE_ANON_KEY'),
    login: need('VERIFY_LOGIN'),
    password: need('VERIFY_PASSWORD'),
  };
  if (opts.writes && !['127.0.0.1', 'localhost'].includes(new URL(env.url).hostname)) {
    console.error('DITOLAK: skrip ini menulis data uji dan hanya boleh ke localhost.');
    process.exit(1);
  }
  return env;
}

/** Masuk lewat store dan tunggu datanya termuat. */
export async function signInStore(store: any): Promise<void> {
  await store.initSupabaseSync();
  const res = await store.login(process.env.VERIFY_LOGIN, process.env.VERIFY_PASSWORD);
  if (!res.success) {
    console.error(`BERHENTI: login gagal: ${res.message}`);
    process.exit(1);
  }
  for (let i = 0; i < 300 && !store.isInitialized(); i++) await new Promise((r) => setTimeout(r, 100));
  if (!store.isInitialized()) {
    console.error(`BERHENTI: data tidak termuat: ${store.getSyncState().lastError}`);
    process.exit(1);
  }
}

/** Header REST dengan identitas pengguna yang sedang masuk. */
export async function signedInHeaders(): Promise<Record<string, string>> {
  const { getSupabaseClient, getSupabaseAnonKey } = await import('../src/lib/supabase');
  const { data } = await getSupabaseClient()!.auth.getSession();
  return {
    apikey: getSupabaseAnonKey(),
    Authorization: `Bearer ${data.session!.access_token}`,
    'Content-Type': 'application/json',
  };
}
