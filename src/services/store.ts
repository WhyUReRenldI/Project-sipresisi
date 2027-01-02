import {
  Register,
  RegisterField,
  RecordItem,
  RekapColumnConfig,
  AuditLog,
  Role,
  User,
  SearchResult,
  ImportBatch,
} from '../types';
import { INITIAL_FIELDS, INITIAL_REKAP_CONFIGS } from '../data/initialData';
import { formatSequenceNumber } from '../utils/sequence';
import { analyzeDuplicateRows, getDedupKey, getIdentityFieldKey } from '../utils/dedup';
import { filterAndSortRekapRows, RekapRowsFilter } from '../utils/rekapRows';
import * as db from '../lib/supabase';
import {
  importLegacySnapshotToSupabase,
  LegacySnapshot,
  readLegacySnapshot,
} from '../lib/legacyMigration';

// ---------------------------------------------------------------------------
// Arsitektur data
//
// TIDAK ADA data yang disimpan di browser. Semua tabel (users, registers,
// fields, records, audit_logs, rekap_configs) dibaca dan ditulis langsung ke
// Supabase. Memori hanya menampung salinan untuk render; setiap perubahan
// langsung dikirim ke database dan setiap perangkat menarik data yang sama.
//
// Yang tersisa di localStorage hanyalah identitas sesi login (tanpa password)
// agar pengguna tidak perlu login ulang saat halaman dimuat kembali.
// ---------------------------------------------------------------------------
const SESSION_KEY = 'app_session_v2';

/** Kunci lama yang menyimpan data/antrean/tombstone di browser. Dihapus. */
const LEGACY_DATA_KEYS = [
  // Sisa versi uji yang memakai Supabase Auth.
  'app_session_v3',
  'app_auth_v1',
  'app_data_users_v4',
  'app_data_registers_v1',
  'app_data_fields_v3',
  'app_data_records_v3',
  'app_data_rekap_configs_v1',
  'app_data_audit_logs_v1',
  'app_data_current_user_v4',
  'app_data_is_auth_v4',
  'app_data_sequences_v1',
  'app_data_deleted_record_ids_v1',
  'app_data_deleted_register_ids_v1',
  'app_data_deleted_field_ids_v1',
  'app_sync_queue_v1',
  'app_tomb_records_v1',
  'app_tomb_registers_v1',
  'app_tomb_fields_v1',
  'app_tomb_rekap_v1',
  'app_tomb_users_v1',
];

/** Jeda pengelompokan perubahan realtime sebelum halaman dimuat ulang. */
const REALTIME_FIRST_DELAY_MS = 1_500;
const REALTIME_MIN_INTERVAL_MS = 5_000;
/** Lama gema realtime dari tulisan sendiri ditunggu untuk diabaikan. */
const OWN_ECHO_TTL_MS = 60_000;

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 jam

type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribeStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let notifyScheduled = false;
function notifyListeners(): void {
  if (notifyScheduled) return;
  notifyScheduled = true;
  const run = () => {
    notifyScheduled = false;
    listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error('Store listener error:', e);
      }
    });
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(run);
  else setTimeout(run, 0);
}

function readSessionRaw(): SessionInfo | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SessionInfo) : null;
  } catch {
    return null;
  }
}

function writeSessionRaw(session: SessionInfo | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch (e) {
    console.error('Gagal menyimpan sesi:', e);
  }
}

// ---------------------------------------------------------------------------
// Tipe publik
// ---------------------------------------------------------------------------
export interface UserResult {
  ok: boolean;
  error?: string;
}

export interface SessionInfo {
  userId: string;
  name: string;
  email: string;
  role: Role;
  token: string;
  expiresAt: number;
}

export interface LoginResult {
  success: boolean;
  message: string;
  user?: User;
  needsMigration?: boolean;
}

export interface SyncState {
  configured: boolean;
  online: boolean;
  tablesReady: boolean;
  authReady: boolean;
  pending: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

export type RecordsSortMode = 'seq_asc' | 'seq_desc' | 'date_desc' | 'date_asc';

export interface RecordsPageQuery {
  registerId: string;
  search?: string;
  startDate?: string;
  endDate?: string;
  sortMode?: RecordsSortMode;
  /** 1-based */
  page: number;
  pageSize: number;
}

export interface RecordsPageResult {
  rows: RecordItem[];
  total: number;
  source: 'server' | 'local';
}

export interface RekapPageQuery extends RekapRowsFilter {
  /** 1-based */
  page: number;
  pageSize: number;
}

export interface RekapPageResult {
  rows: Array<Record<string, string>>;
  total: number;
  /** Jumlah baris rekap sebelum filter. */
  maxRows: number;
  source: 'server' | 'local';
}

export interface GlobalSearchResult {
  results: SearchResult[];
  total: number;
  truncated: boolean;
}

interface RegisterIndex {
  identityKey: string | null;
  stale: boolean;
  rows: Map<string, RecordItem>;
}

interface StoreState {
  users: User[];
  registers: Register[];
  fields: RegisterField[];
  records: RecordItem[];
  rekap: RekapColumnConfig[];
  audit: AuditLog[];
  importBatches: ImportBatch[];
}

const emptyState = (): StoreState => ({
  users: [],
  registers: [],
  fields: [],
  records: [],
  rekap: [],
  audit: [],
  importBatches: [],
});

const randomToken = (): string => {
  try {
    const buf = new Uint8Array(24);
    crypto.getRandomValues(buf);
    return Array.from(buf)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  }
};

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------
class DataStore {
  private state: StoreState = emptyState();
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private refreshTimer: any = null;
  private recordFlushTimer: any = null;
  private lastRecordFlushAt = 0;
  /** Perubahan realtime yang belum diterapkan (null = dihapus). */
  private pendingRecords = new Map<string, { registerId: string; record: RecordItem | null }>();
  /** Register yang berubah selama tab tersembunyi. */
  private changedRegisters = new Set<string>();
  private ownEchoes = new Map<string, number>();
  private realtimeOff: (() => void) | null = null;
  private dirtyTables = new Set<db.SupabaseTable>();
  private health: db.DatabaseHealth | null = null;
  private legacySnapshot: LegacySnapshot | null = null;
  // Cache records bersifat lazy: saat awal hanya katalog (register/fields/
  // users/rekap) yang dimuat. Daftar record diambil per register atau per
  // halaman lewat RPC app_records_page, jadi browser tidak menarik ribuan
  // baris saat boot.
  private loadedRegisterIds = new Set<string>();
  private registerLoadPromises = new Map<string, Promise<void>>();
  private allRecordsLoaded = false;
  private allRecordsPromise: Promise<void> | null = null;
  private registerCounts: Record<string, number> = {};
  /** Indeks ringan per register: nomor urut + nomor identitas saja. */
  private registerIndexes = new Map<string, RegisterIndex>();
  private indexPromises = new Map<string, Promise<boolean>>();
  private indexLate = new Map<string, Map<string, RecordItem | null>>();
  /** Naik setiap data record berubah. */
  private recordsVersion = 0;
  /** Versi per register: halaman register hanya memuat ulang miliknya. */
  private registerVersions = new Map<string, number>();
  private registersEpoch = 0;
  private sync: SyncState = {
    configured: db.isSupabaseConfigured(),
    online: false,
    tablesReady: false,
    authReady: false,
    pending: 0,
    lastSyncAt: null,
    lastError: null,
  };

  constructor() {
    // Read, but do not delete, data from older browser-only versions. It is
    // removed only after a successful upload to Supabase.
    this.legacySnapshot = readLegacySnapshot();
  }

  /** Buang seluruh data lama yang dulu disimpan di browser. */
  private purgeLegacyStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      LEGACY_DATA_KEYS.forEach((k) => localStorage.removeItem(k));
      this.legacySnapshot = null;
    } catch (e) {
      console.warn('Pembersihan storage lama gagal:', e);
    }
  }

  /**
   * Move data from the legacy browser database into Supabase before the old
   * keys are deleted.
   *
   * - If the database already has a register catalog, Supabase wins and the
   *   stale browser copy is discarded.
   * - If the database is empty, the legacy catalog and records are uploaded,
   *   then the browser copy is removed.
   * - If Supabase is not configured or the SQL install has not run, the
   *   browser copy is kept so the migration can be retried later.
   */
  private async migrateLegacyDataIfPossible(): Promise<void> {
    if (!this.legacySnapshot) {
      this.purgeLegacyStorage();
      return;
    }
    if (!db.isSupabaseConfigured()) return;

    const health = await db.checkDatabaseHealth();
    if (!health.reachable) return;

    const coreTables = ['users', 'registers', 'fields', 'records'] as const;
    if (coreTables.some((table) => !health.tables[table])) return;

    const remoteRegisters = await db.fetchRegistersFromSupabase();
    if (remoteRegisters === null) return;

    if (remoteRegisters.length > 0) {
      // Database sudah berisi katalog: data pusat yang menang.
      this.purgeLegacyStorage();
      return;
    }

    const migrated = await importLegacySnapshotToSupabase(this.legacySnapshot);
    if (migrated) {
      this.purgeLegacyStorage();
    } else {
      this.sync.lastError =
        'Migrasi data lama ke database gagal. Data browser dipertahankan; muat ulang halaman untuk mencoba lagi.';
    }
  }

  // -------------------------------------------------------------------------
  // Auth (sesi hanya identitas; password tidak pernah disimpan)
  // -------------------------------------------------------------------------
  getSession(): SessionInfo | null {
    const s = readSessionRaw();
    if (!s || !s.userId || !s.expiresAt) return null;
    if (Date.now() > s.expiresAt) {
      writeSessionRaw(null);
      notifyListeners();
      return null;
    }
    return s;
  }

  isAuthenticated(): boolean {
    return this.getSession() !== null;
  }

  getCurrentUser(): User | null {
    const session = this.getSession();
    if (!session) return null;
    const inDb = this.state.users.find((u) => u.id === session.userId);
    if (inDb) return inDb;
    return {
      id: session.userId,
      name: session.name,
      email: session.email,
      role: session.role,
    };
  }

  setCurrentUser(user: User): void {
    const session = this.getSession();
    if (!session || session.userId !== user.id) return;
    writeSessionRaw({
      ...session,
      name: user.name,
      email: user.email,
      role: user.role,
    });
    notifyListeners();
  }

  async login(loginName: string, password: string): Promise<LoginResult> {
    const login = (loginName || '').trim();
    if (!login || !password) {
      return { success: false, message: 'Username dan password wajib diisi.' };
    }
    if (!db.isSupabaseConfigured()) {
      return {
        success: false,
        message: 'Sistem belum siap. Silakan hubungi administrator unit.',
      };
    }

    let result = await db.loginWithPassword(login, password);
    if (!result.ok && result.needsMigration) {
      result = await this.legacyLogin(login, password);
    }

    if (!result.ok || !result.user) {
      return {
        success: false,
        message: result.error || 'Login gagal.',
        needsMigration: result.needsMigration,
      };
    }

    const user = result.user;
    const session: SessionInfo = {
      userId: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      token: randomToken(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    writeSessionRaw(session);

    const idx = this.state.users.findIndex((u) => u.id === user.id);
    if (idx === -1) this.state.users = [...this.state.users, user];
    else this.state.users[idx] = { ...this.state.users[idx], ...user };

    this.addAuditLog(
      'CREATE',
      'AUTH',
      user.id,
      `User ${user.name} (${user.role}) berhasil masuk ke sistem.`
    );
    notifyListeners();
    return { success: true, message: 'Berhasil login.', user };
  }

  /** Jalur transisi sebelum SQL keamanan dijalankan di Supabase. */
  private async legacyLogin(login: string, password: string): Promise<db.AuthResult> {
    const client = db.getSupabaseClient();
    if (!client)
      return { ok: false, error: 'Sistem belum siap. Silakan hubungi administrator unit.' };
    const { data, error } = await client
      .from('users')
      .select('id,name,email,role,nrp,department,password')
      .ilike('email', login)
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        needsMigration: true,
        error: 'Sistem sedang dalam pemeliharaan. Silakan hubungi administrator unit.',
      };
    }
    if (!data || data.password !== password) {
      return { ok: false, error: 'Username atau password salah.' };
    }
    return {
      ok: true,
      user: {
        id: data.id,
        name: data.name,
        email: data.email,
        role: data.role,
        nrp: data.nrp || undefined,
        department: data.department || undefined,
      },
    };
  }

  logout(): void {
    const user = this.getCurrentUser();
    if (user) {
      this.addAuditLog('DELETE', 'AUTH', user.id, `User ${user.name} keluar dari sistem.`);
    }
    writeSessionRaw(null);
    notifyListeners();
  }

  // -------------------------------------------------------------------------
  // Users
  // -------------------------------------------------------------------------
  getUsers(): User[] {
    return this.state.users;
  }

  /** Simpan perubahan akun. Layar baru berubah setelah database menerimanya. */
  async updateUser(userId: string, updatedFields: Partial<User>): Promise<UserResult> {
    const current = this.state.users.find((u) => u.id === userId);
    if (!current) return { ok: false, error: 'Akun tidak ditemukan.' };

    const { password, ...safeFields } = updatedFields;
    const updated: User = { ...current, ...safeFields };
    const error = await this.saveUser(updated, password, false);
    if (error) return { ok: false, error };

    this.state.users = this.state.users.map((u) => (u.id === userId ? updated : u));
    if (this.getSession()?.userId === userId) this.setCurrentUser(updated);
    this.addAuditLog(
      'UPDATE',
      'USER_SETTING',
      userId,
      `Admin mengubah data${password ? ' & password ' : ' '}akun user: ${updated.name} (${updated.email})`
    );
    notifyListeners();
    return { ok: true };
  }

  async addUser(newUser: Partial<User>): Promise<UserResult> {
    const created: User = {
      id: `usr_${Date.now()}`,
      name: newUser.name || 'User Baru',
      email: (newUser.email || `user_${Date.now()}`).trim(),
      role: newUser.role || 'USER',
      nrp: newUser.nrp || undefined,
      department: newUser.department || undefined,
    };
    const error = await this.saveUser(created, newUser.password, true);
    if (error) return { ok: false, error };

    if (!this.state.users.some((u) => u.id === created.id)) this.state.users = [...this.state.users, created];
    this.addAuditLog(
      'CREATE',
      'USER_SETTING',
      created.id,
      `Admin membuat akun user baru: ${created.name} (${created.email})`
    );
    notifyListeners();
    return { ok: true };
  }

  async deleteUser(userId: string): Promise<UserResult> {
    const target = this.state.users.find((u) => u.id === userId);
    if (!target) return { ok: false, error: 'Akun tidak ditemukan.' };
    if (!(await db.deleteUserFromSupabase(userId))) {
      return { ok: false, error: 'Gagal menghapus akun di database. Coba lagi.' };
    }

    this.state.users = this.state.users.filter((u) => u.id !== userId);
    this.addAuditLog(
      'DELETE',
      'USER_SETTING',
      userId,
      `Admin menghapus akun user: ${target.name} (${target.email})`
    );
    notifyListeners();
    return { ok: true };
  }

  /** Akun dulu, baru password: password tidak bisa disimpan untuk akun yang belum ada. */
  private async saveUser(user: User, password: string | undefined, isNew: boolean): Promise<string | null> {
    const login = user.email.trim().toLowerCase();
    if (this.state.users.some((u) => u.id !== user.id && u.email.trim().toLowerCase() === login)) {
      return 'Nama pengguna sudah dipakai akun lain.';
    }
    const saved = isNew ? await db.insertUserToSupabase(user) : await db.updateUserInSupabase(user);
    if (!saved) return 'Gagal menyimpan akun ke database. Coba lagi.';
    if (!password || (await db.setPasswordInSupabase(user.id, password))) return null;
    if (isNew) await db.deleteUserFromSupabase(user.id);
    return isNew
      ? 'Akun tidak dibuat karena kata sandi gagal disimpan. Coba lagi.'
      : 'Data akun tersimpan, tetapi kata sandi gagal diganti. Coba lagi.';
  }

  // -------------------------------------------------------------------------
  // Registers
  // -------------------------------------------------------------------------
  getRegisters(): Register[] {
    return [...this.state.registers].sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getRegisterByCode(code: string): Register | undefined {
    return this.state.registers.find((r) => r.code === code || r.id === code);
  }

  updateRegister(codeOrId: string, updatedData: Partial<Register>): boolean {
    const idx = this.state.registers.findIndex(
      (r) => r.code === codeOrId || r.id === codeOrId
    );
    if (idx === -1) return false;

    const oldReg = this.state.registers[idx];
    const updatedReg: Register = {
      ...oldReg,
      ...updatedData,
      id: oldReg.id,
      code: updatedData.code ? updatedData.code.trim().toUpperCase() : oldReg.code,
    };
    this.state.registers = this.state.registers.map((r, i) => (i === idx ? updatedReg : r));

    void db.upsertRegistersToSupabase([updatedReg]).then((ok) => {
      if (!ok) this.failAndReload('Gagal menyimpan register ke database.');
    });

    this.addAuditLog(
      'UPDATE',
      updatedReg.code,
      undefined,
      `Mengubah nama/detail register ${updatedReg.code}: "${oldReg.name}" -> "${updatedReg.name}"`
    );
    notifyListeners();
    return true;
  }

  addRegister(newRegData: {
    code?: string;
    name: string;
    category?: 'B1-B19' | 'Register Tambahan';
    description?: string;
  }): { success: boolean; register?: Register; message?: string } {
    let code = newRegData.code?.trim().toUpperCase();
    if (!code) {
      const rCodes = this.getRegisters()
        .map((r) => r.code)
        .filter((c) => /^R\d+$/i.test(c))
        .map((c) => parseInt(c.replace(/^R/i, ''), 10))
        .filter((num) => !isNaN(num));
      const maxR = rCodes.length > 0 ? Math.max(...rCodes) : 37;
      code = `R${maxR + 1}`;
    }

    if (this.getRegisters().some((r) => r.code === code || r.id === code)) {
      return {
        success: false,
        message: `Kode register "${code}" sudah ada dalam sistem! Gunakan kode lain (misal R38, R39).`,
      };
    }

    const newReg: Register = {
      id: code,
      code,
      name: newRegData.name.trim(),
      category: newRegData.category || 'Register Tambahan',
      description: newRegData.description?.trim() || undefined,
      displayOrder: this.state.registers.length + 1,
      isActive: true,
    };

    const newFields: RegisterField[] = [
      { id: `f_${code}_1`, registerId: code, fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_2`, registerId: code, fieldKey: 'no_surat', fieldLabel: 'NO. SURAT / BERKAS / LP', fieldType: 'text', displayOrder: 2, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_3`, registerId: code, fieldKey: 'tanggal', fieldLabel: 'TANGGAL', fieldType: 'date', displayOrder: 3, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_4`, registerId: code, fieldKey: 'nama_subjek', fieldLabel: 'NAMA SUBJEK / TSK / PEMOHON', fieldType: 'text', displayOrder: 4, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_5`, registerId: code, fieldKey: 'keterangan', fieldLabel: 'KETERANGAN', fieldType: 'textarea', displayOrder: 5, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
    ];

    this.state.registers = [...this.state.registers, newReg];
    this.state.fields = [...this.state.fields, ...newFields];

    void (async () => {
      const okReg = await db.upsertRegistersToSupabase([newReg]);
      const okFields = await db.upsertFieldsToSupabase(newFields);
      if (!okReg || !okFields) this.failAndReload('Gagal menyimpan register baru ke database.');
    })();

    this.addAuditLog(
      'CREATE',
      code,
      undefined,
      `Menambahkan buku register baru [${code}]: "${newReg.name}"`
    );
    notifyListeners();
    return { success: true, register: newReg };
  }

  deleteRegister(codeOrId: string): boolean {
    const idx = this.state.registers.findIndex(
      (r) => r.code === codeOrId || r.id === codeOrId
    );
    if (idx === -1) return false;

    const reg = this.state.registers[idx];
    const regKey = reg.id || reg.code;

    this.state.registers = this.state.registers.filter((_, i) => i !== idx);
    this.state.fields = this.state.fields.filter((f) => f.registerId !== regKey);

    void db.deleteRegisterFromSupabase(regKey).then((ok) => {
      if (!ok) this.failAndReload('Gagal menghapus register di database.');
    });

    this.addAuditLog(
      'DELETE',
      reg.code,
      undefined,
      `Menghapus buku register [${reg.code}]: "${reg.name}"`
    );
    notifyListeners();
    return true;
  }

  // -------------------------------------------------------------------------
  // Fields
  // -------------------------------------------------------------------------
  getFieldsByRegisterId(registerId: string): RegisterField[] {
    const found = this.state.fields
      .filter((f) => f.registerId === registerId && f.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    if (found.length > 0) return found;

    if (!this.initialized) {
      return INITIAL_FIELDS.filter((f) => f.registerId === registerId && f.isActive);
    }
    return [];
  }

  getAllFields(): RegisterField[] {
    return this.state.fields;
  }

  saveFieldsForRegister(registerId: string, fields: RegisterField[]): void {
    const oldRegFields = this.state.fields.filter((f) => f.registerId === registerId);
    const otherFields = this.state.fields.filter((f) => f.registerId !== registerId);

    const normalized = fields.map((f, idx) => ({
      ...f,
      registerId,
      displayOrder: idx + 1,
      groupHeader: f.groupHeader ? f.groupHeader.trim() : undefined,
    }));

    const newIds = new Set(normalized.map((f) => f.id));
    const removed = oldRegFields.filter((f) => !newIds.has(f.id));

    this.state.fields = [...otherFields, ...normalized];

    void (async () => {
      const okUpsert = await db.upsertFieldsToSupabase(normalized);
      const deleteResults = await Promise.all(
        removed.map((f) => db.deleteFieldFromSupabase(f.id))
      );
      if (!okUpsert || deleteResults.some((ok) => !ok)) {
        this.failAndReload('Gagal menyimpan struktur kolom ke database.');
      }
    })();

    this.addAuditLog(
      'REKAP_CONFIG',
      registerId,
      undefined,
      `Memperbarui struktur ${fields.length} kolom untuk Register ${registerId}`
    );
    notifyListeners();
  }

  resetFieldsToDefault(registerId: string): RegisterField[] {
    const defaultFields = INITIAL_FIELDS.filter((f) => f.registerId === registerId);
    const targetFields: RegisterField[] = defaultFields.length
      ? defaultFields
      : [
          { id: `f_${registerId}_1`, registerId, fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
          { id: `f_${registerId}_2`, registerId, fieldKey: 'no_surat', fieldLabel: 'NO. SURAT / BERKAS / LP', fieldType: 'text', displayOrder: 2, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
          { id: `f_${registerId}_3`, registerId, fieldKey: 'tanggal', fieldLabel: 'TANGGAL', fieldType: 'date', displayOrder: 3, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
          { id: `f_${registerId}_4`, registerId, fieldKey: 'nama_subjek', fieldLabel: 'NAMA SUBJEK / TSK / PEMOHON', fieldType: 'text', displayOrder: 4, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
          { id: `f_${registerId}_5`, registerId, fieldKey: 'uraian', fieldLabel: 'URAIAN / KASUS / PERKARA', fieldType: 'text', displayOrder: 5, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
          { id: `f_${registerId}_6`, registerId, fieldKey: 'keterangan', fieldLabel: 'KETERANGAN', fieldType: 'textarea', displayOrder: 6, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
        ];

    this.saveFieldsForRegister(registerId, targetFields);
    return targetFields;
  }

  addField(field: Omit<RegisterField, 'id'>): RegisterField {
    const newField: RegisterField = {
      ...field,
      id: `f_${field.registerId}_${Date.now()}`,
    };
    this.state.fields = [...this.state.fields, newField];
    void db.upsertFieldsToSupabase([newField]).then((ok) => {
      if (!ok) this.failAndReload('Gagal menyimpan kolom baru ke database.');
    });
    notifyListeners();
    return newField;
  }

  updateField(updatedField: RegisterField): void {
    const idx = this.state.fields.findIndex((f) => f.id === updatedField.id);
    if (idx === -1) return;
    this.state.fields = this.state.fields.map((f, i) => (i === idx ? updatedField : f));
    void db.upsertFieldsToSupabase([updatedField]).then((ok) => {
      if (!ok) this.failAndReload('Gagal menyimpan kolom ke database.');
    });
    notifyListeners();
  }

  deleteField(fieldId: string): void {
    this.state.fields = this.state.fields.filter((f) => f.id !== fieldId);
    void db.deleteFieldFromSupabase(fieldId).then((ok) => {
      if (!ok) this.failAndReload('Gagal menghapus kolom di database.');
    });
    notifyListeners();
  }

  // -------------------------------------------------------------------------
  // Records
  // -------------------------------------------------------------------------
  getAllRecords(): RecordItem[] {
    return this.state.records.filter((r) => !r.deletedAt);
  }

  getRecords(registerId: string): RecordItem[] {
    return this.getAllRecords()
      .filter((r) => r.registerId === registerId)
      .sort((a, b) => {
        const seqA =
          a.values?._sequence_number ?? parseInt(String(a.values?.no_urut || '0'), 10) ?? 0;
        const seqB =
          b.values?._sequence_number ?? parseInt(String(b.values?.no_urut || '0'), 10) ?? 0;
        if (seqA !== seqB) return seqA - seqB;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
  }

  /** Apakah seluruh record (semua register) sudah ada di cache memori. */
  areAllRecordsLoaded(): boolean {
    return this.allRecordsLoaded;
  }

  getRecordsVersion(): number {
    return this.recordsVersion;
  }

  private bumpRecordsVersion(): void {
    this.recordsVersion += 1;
  }

  /** Naik hanya bila data register ini berubah di database. */
  getRegisterVersion(registerId: string): number {
    return this.registersEpoch + (this.registerVersions.get(registerId) || 0);
  }

  private touchRegister(registerId: string): void {
    this.registerVersions.set(registerId, (this.registerVersions.get(registerId) || 0) + 1);
    this.bumpRecordsVersion();
  }

  /**
   * Panggil saat menulis record. Halaman dimuat ulang setelah tulisan sampai di
   * database, dan gema realtime-nya tidak memicu muat ulang kedua.
   */
  private trackWrite(registerId: string, ids: string[], write: Promise<boolean>): Promise<boolean> {
    const expires = Date.now() + OWN_ECHO_TTL_MS;
    ids.forEach((id) => this.ownEchoes.set(id, expires));
    this.bumpRecordsVersion();
    // Tanpa RPC halaman, tabel dibaca dari cache yang sudah diperbarui.
    if (!db.getSchemaFeatures().recordsPage) this.touchRegister(registerId);
    return write.then((ok) => {
      if (!ok) ids.forEach((id) => this.ownEchoes.delete(id));
      this.touchRegister(registerId);
      notifyListeners();
      return ok;
    });
  }

  /** Record untuk nomor urut & duplikat: cache penuh bila ada, selain itu indeks. */
  private lightRecords(registerId: string): RecordItem[] {
    if (this.isRegisterRecordsLoaded(registerId)) {
      return this.state.records.filter((r) => r.registerId === registerId && !r.deletedAt);
    }
    return Array.from(this.registerIndexes.get(registerId)?.rows.values() ?? []);
  }

  /** Isi indeks register (nomor urut + identitas); panggil ensureRegisterIndex dulu. */
  getIndexedRecords(registerId: string): RecordItem[] {
    return this.lightRecords(registerId);
  }

  /** Terapkan record baru/berubah (atau hapus) ke cache yang sedang dipakai. */
  private applyToCache(changes: Map<string, { registerId: string; record: RecordItem | null }>): void {
    const cached = new Map<string, RecordItem | null>();
    changes.forEach(({ registerId, record }, id) => {
      this.indexLate.get(registerId)?.set(id, record);
      const index = this.registerIndexes.get(registerId);
      if (index) {
        if (record) index.rows.set(id, record);
        else index.rows.delete(id);
      }
      if (this.isRegisterRecordsLoaded(registerId)) cached.set(id, record);
    });
    if (cached.size === 0) return;
    const next = this.state.records
      .filter((r) => cached.get(r.id) !== null)
      .map((r) => {
        const changed = cached.get(r.id);
        cached.delete(r.id);
        return changed ?? r;
      });
    const added = Array.from(cached.values()).filter((r): r is RecordItem => !!r);
    this.state.records = [...added, ...next];
  }

  /**
   * Muat indeks ringan satu register (nomor urut + nomor identitas), dipakai
   * form input/edit dan impor. Mengembalikan false bila gagal dimuat.
   */
  async ensureRegisterIndex(registerId: string, fresh = false): Promise<boolean> {
    if (this.isRegisterRecordsLoaded(registerId)) return true;
    const identityKey = getIdentityFieldKey(this.getFieldsByRegisterId(registerId));
    const current = this.registerIndexes.get(registerId);
    if (!fresh && current && !current.stale && current.identityKey === identityKey) return true;
    const inflight = this.indexPromises.get(registerId);
    if (inflight) return inflight;

    const task = (async () => {
      // Dipasang lebih dulu agar perubahan yang masuk selama unduhan tercatat.
      const late = new Map<string, RecordItem | null>();
      this.indexLate.set(registerId, late);
      const rows = await db.fetchRegisterIndexFromSupabase(registerId, identityKey);
      this.indexLate.delete(registerId);
      if (!rows) return false;
      const map = new Map(rows.map((r) => [r.id, r]));
      late.forEach((record, id) => (record ? map.set(id, record) : map.delete(id)));
      this.registerIndexes.set(registerId, { identityKey, stale: false, rows: map });
      this.bumpRecordsVersion();
      notifyListeners();
      return true;
    })().finally(() => {
      this.indexPromises.delete(registerId);
    });
    this.indexPromises.set(registerId, task);
    return task;
  }

  /** Apakah record satu register sudah ada di cache memori. */
  isRegisterRecordsLoaded(registerId: string): boolean {
    return this.allRecordsLoaded || this.loadedRegisterIds.has(registerId);
  }

  /**
   * Jumlah record aktif per register tanpa memuat barisnya: memakai cache bila
   * register sudah dimuat, selain itu angka dari view v_register_stats.
   */
  getRegisterRecordCount(registerIdOrCode: string): number {
    if (this.isRegisterRecordsLoaded(registerIdOrCode)) {
      return this.state.records.filter(
        (r) => r.registerId === registerIdOrCode && !r.deletedAt
      ).length;
    }
    return this.registerCounts[registerIdOrCode] ?? 0;
  }

  private applyViewCounts(counts: Record<string, number> | null): void {
    if (!counts) return;
    const next: Record<string, number> = { ...this.registerCounts };
    this.state.registers.forEach((r) => {
      if (counts[r.code] !== undefined) {
        next[r.id] = counts[r.code];
        next[r.code] = counts[r.code];
      }
    });
    this.registerCounts = next;
  }

  private recomputeRegisterCounts(): void {
    const counts: Record<string, number> = {};
    this.state.registers.forEach((r) => {
      counts[r.id] = 0;
      counts[r.code] = 0;
    });
    this.state.records.forEach((r) => {
      if (r.deletedAt) return;
      counts[r.registerId] = (counts[r.registerId] || 0) + 1;
    });
    this.state.registers.forEach((r) => {
      if (r.code !== r.id) counts[r.code] = counts[r.id] || 0;
    });
    this.registerCounts = counts;
  }

  /** Muat semua record satu register ke cache (fallback tanpa RPC halaman). */
  async ensureRegisterRecords(registerId: string): Promise<void> {
    if (this.isRegisterRecordsLoaded(registerId)) return;
    const inflight = this.registerLoadPromises.get(registerId);
    if (inflight) return inflight;

    const task = (async () => {
      const fetched = await db.fetchRecordsByRegisterFromSupabase(registerId);
      if (fetched === null) return;
      const active = fetched.filter((r) => !r.deletedAt);
      const others = this.state.records.filter((r) => r.registerId !== registerId);
      this.state.records = [...others, ...active];
      this.loadedRegisterIds.add(registerId);
      this.registerCounts[registerId] = active.length;
      this.bumpRecordsVersion();
      this.sync.lastSyncAt = new Date().toISOString();
      notifyListeners();
    })().finally(() => {
      this.registerLoadPromises.delete(registerId);
    });

    this.registerLoadPromises.set(registerId, task);
    return task;
  }

  /** Muat semua record semua register. Mahal: hanya backup dan fallback tanpa RPC. */
  async ensureAllRecords(): Promise<void> {
    if (this.allRecordsLoaded) return;
    if (this.allRecordsPromise) return this.allRecordsPromise;

    this.allRecordsPromise = (async () => {
      const fetched = await db.fetchRecordsFromSupabase();
      if (fetched === null) return;
      this.state.records = fetched.filter((r) => !r.deletedAt);
      this.allRecordsLoaded = true;
      this.loadedRegisterIds = new Set(
        this.state.registers.flatMap((r) => [r.id, r.code])
      );
      this.recomputeRegisterCounts();
      this.bumpRecordsVersion();
      this.sync.lastSyncAt = new Date().toISOString();
      notifyListeners();
    })().finally(() => {
      this.allRecordsPromise = null;
    });

    return this.allRecordsPromise;
  }

  /**
   * Query satu halaman records untuk RegisterView: di database lewat RPC
   * app_records_page bila tersedia; bila skema belum punya RPC tersebut,
   * fallback memuat satu register lalu memfilter di klien.
   */
  async queryRecordsPage(q: RecordsPageQuery): Promise<RecordsPageResult> {
    const pageSize = Math.max(1, q.pageSize || 10);
    const page = Math.max(1, q.page || 1);
    const offset = (page - 1) * pageSize;

    if (db.isSupabaseConfigured() && db.getSchemaFeatures().recordsPage) {
      const server = await db.fetchRecordsPageFromSupabase({
        registerId: q.registerId,
        search: q.search,
        dateFrom: q.startDate,
        dateTo: q.endDate,
        sort: q.sortMode || 'seq_asc',
        limit: pageSize,
        offset,
      });
      if (server) {
        return { rows: server.rows, total: server.total, source: 'server' };
      }
    }

    await this.ensureRegisterRecords(q.registerId);
    const local = this.filterAndSortRecords(q.registerId, q);
    return {
      rows: local.slice(offset, offset + pageSize),
      total: local.length,
      source: 'local',
    };
  }

  /** Filter + urut records di memori (fallback bila RPC belum terpasang). */
  private filterAndSortRecords(registerId: string, q: RecordsPageQuery): RecordItem[] {
    const records = this.getRecords(registerId);
    const search = (q.search || '').trim().toLowerCase();

    const filtered = records.filter((rec) => {
      if (q.startDate || q.endDate) {
        let recDateStr = '';
        if (rec.values?.tanggal) {
          recDateStr = String(rec.values.tanggal);
        } else {
          const foundVal = Object.values(rec.values || {}).find(
            (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)
          );
          if (foundVal) recDateStr = String(foundVal);
          else if (rec.createdAt) recDateStr = rec.createdAt.substring(0, 10);
        }

        if (recDateStr) {
          const dateOnly = recDateStr.substring(0, 10);
          if (q.startDate && dateOnly < q.startDate) return false;
          if (q.endDate && dateOnly > q.endDate) return false;
        } else {
          return false;
        }
      }

      if (!search) return true;
      return Object.values(rec.values).some((val) =>
        String(val ?? '').toLowerCase().includes(search)
      );
    });

    const sortMode = q.sortMode || 'seq_asc';
    return [...filtered].sort((a, b) => {
      if (sortMode === 'seq_asc' || sortMode === 'seq_desc') {
        const seqA =
          Number(a.values?._sequence_number) || parseInt(String(a.values?.no_urut || '0'), 10) || 0;
        const seqB =
          Number(b.values?._sequence_number) || parseInt(String(b.values?.no_urut || '0'), 10) || 0;
        return sortMode === 'seq_asc' ? seqA - seqB : seqB - seqA;
      }
      const dateA = new Date(a.values?.tanggal || a.createdAt).getTime();
      const dateB = new Date(b.values?.tanggal || b.createdAt).getTime();
      return sortMode === 'date_desc' ? dateB - dateA : dateA - dateB;
    });
  }

  getRecordById(recordId: string): RecordItem | undefined {
    return this.state.records.find((r) => r.id === recordId && !r.deletedAt);
  }

  getRegisterNextSequenceNumber(registerId: string): { nextNum: number; formatted: string } {
    const active = this.lightRecords(registerId);
    const used = new Set<number>();
    let minVal = Infinity;

    active.forEach((rec) => {
      const rawSeq = rec.values?._sequence_number;
      let parsed = typeof rawSeq === 'number' && !isNaN(rawSeq) ? rawSeq : 0;
      if (!parsed && rec.values?.no_urut) {
        parsed = parseInt(String(rec.values.no_urut).trim(), 10);
      }
      if (parsed && !isNaN(parsed) && parsed > 0) {
        used.add(parsed);
        if (parsed < minVal) minVal = parsed;
      }
    });

    if (used.size === 0) return { nextNum: 1, formatted: formatSequenceNumber(1) };

    const startNum = minVal > 10 ? minVal : 1;
    let candidate = startNum;
    while (used.has(candidate)) candidate++;

    return { nextNum: candidate, formatted: formatSequenceNumber(candidate) };
  }

  createRecord(registerId: string, values: Record<string, any>): RecordItem {
    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();

    const activeRegRecords = this.lightRecords(registerId);

    const existingNoUruts = new Set<string>();
    const existingSeqNums = new Set<number>();

    activeRegRecords.forEach((rec) => {
      const seq = rec.values?._sequence_number;
      const noUrutStr = rec.values?.no_urut ? String(rec.values.no_urut).trim() : '';
      if (typeof seq === 'number' && !isNaN(seq)) existingSeqNums.add(seq);
      if (noUrutStr) {
        existingNoUruts.add(noUrutStr);
        const parsed = parseInt(noUrutStr, 10);
        if (!isNaN(parsed)) existingSeqNums.add(parsed);
      }
    });

    const { nextNum } = this.getRegisterNextSequenceNumber(registerId);
    let assignedSeqNum = values._sequence_number ? Number(values._sequence_number) : nextNum;
    let assignedNoUrut =
      values.no_urut && String(values.no_urut).trim() !== ''
        ? formatSequenceNumber(values.no_urut)
        : formatSequenceNumber(assignedSeqNum);

    if (existingSeqNums.has(assignedSeqNum) || existingNoUruts.has(assignedNoUrut)) {
      let candidate = assignedSeqNum + 1;
      while (
        existingSeqNums.has(candidate) ||
        existingNoUruts.has(formatSequenceNumber(candidate))
      ) {
        candidate++;
      }
      assignedSeqNum = candidate;
      assignedNoUrut = formatSequenceNumber(assignedSeqNum);
    }

    const refRegisterCode = values._refRegisterCode || '';
    const refRecordId = values._refRecordId || '';
    const refKeyValue = values._refKeyValue || '';

    const regFields = this.getFieldsByRegisterId(registerId);
    const candidateKey = getDedupKey(regFields, values);
    const duplicateKeyExists =
      candidateKey !== null &&
      activeRegRecords.some((r) => getDedupKey(regFields, r.values) === candidateKey);

    const newRecord: RecordItem = {
      id: `rec_${registerId.toLowerCase()}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      registerId,
      values: {
        ...values,
        _sequence_number: assignedSeqNum,
        no_urut: assignedNoUrut,
        _refRegisterCode: refRegisterCode,
        _refRecordId: refRecordId,
        _refKeyValue: refKeyValue,
      },
      createdBy: userName,
      createdAt: now,
      updatedBy: userName,
      updatedAt: now,
      refRegisterCode: refRegisterCode || undefined,
      refRecordId: refRecordId || undefined,
      refKeyValue: refKeyValue || undefined,
      dedupKey: candidateKey && !duplicateKeyExists ? candidateKey : null,
      _synced: true,
    };

    this.applyToCache(new Map([[newRecord.id, { registerId, record: newRecord }]]));
    this.registerCounts[registerId] = (this.registerCounts[registerId] || 0) + 1;
    void this.trackWrite(registerId, [newRecord.id], db.upsertRecordToSupabase(newRecord)).then((ok) => {
      if (!ok) this.failAndReload('Gagal menyimpan data ke database.');
    });

    const reg = this.getRegisterByCode(registerId);
    this.addAuditLog(
      'CREATE',
      reg?.code || registerId,
      newRecord.id,
      `Membuat data baru (No. Urut: ${assignedNoUrut}) pada ${reg?.name || registerId}`
    );
    notifyListeners();
    return newRecord;
  }

  /**
   * Impor banyak record sekaligus (dipakai importer Excel/CSV). Berbeda dengan
   * memanggil createRecord per baris, method ini mengirim record dalam batch
   * ke Supabase dan menunggu sampai selesai, sehingga ribuan baris tidak
   * hilang di tengah jalan karena antrean fetch yang tidak ditunggu.
   */
  async importRecordsBulk(
    registerId: string,
    rowsValues: Record<string, any>[],
    onProgress?: (done: number, total: number) => void,
    options?: { skipDuplicates?: boolean; fileName?: string }
  ): Promise<{ success: boolean; count: number; skipped: number; batchId?: string; message: string }> {
    if (rowsValues.length === 0) {
      return { success: true, count: 0, skipped: 0, message: 'Tidak ada baris untuk diimpor.' };
    }

    // Tanpa indeks, duplikat tidak terdeteksi; lebih aman batal daripada ganda.
    if (!(await this.ensureRegisterIndex(registerId))) {
      return {
        success: false,
        count: 0,
        skipped: 0,
        message: 'Gagal memeriksa data yang sudah ada di database. Belum ada data yang diimpor, silakan coba lagi.',
      };
    }

    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();
    const stamp = Date.now();
    const reg = this.getRegisters().find((r) => r.id === registerId) || this.getRegisterByCode(registerId);
    const regFields = this.getFieldsByRegisterId(registerId);
    const identityFieldKey = getIdentityFieldKey(regFields);
    const existingActive = this.lightRecords(registerId);

    const analysis = analyzeDuplicateRows(regFields, existingActive, rowsValues);
    const duplicateIndexes = new Set<number>([
      ...analysis.duplicateExistingRows,
      ...analysis.duplicateInFileRows,
    ]);
    const skipDuplicates = options?.skipDuplicates !== false;
    const rowsToInsert = skipDuplicates
      ? rowsValues.filter((_, idx) => !duplicateIndexes.has(idx))
      : rowsValues;
    const skipped = rowsValues.length - rowsToInsert.length;

    if (rowsToInsert.length === 0) {
      return {
        success: true,
        count: 0,
        skipped,
        message: `Semua ${skipped} baris dilewati karena duplikat (nomor identitas sudah ada atau muncul ganda di file).`,
      };
    }

    const batchId = `imp_${stamp}_${Math.random().toString(36).substring(2, 6)}`;

    // Kunci dedup hanya dipasang untuk baris yang benar-benar unik; bila user
    // memaksa impor duplikat, kuncinya dikosongkan agar tidak melanggar unique index.
    const existingKeys = new Set<string>();
    existingActive.forEach((r) => {
      const k = getDedupKey(regFields, r.values);
      if (k) existingKeys.add(k);
    });
    const seenKeptKeys = new Set<string>();

    const newRecords: RecordItem[] = rowsToInsert.map((values, idx) => {
      const refRegisterCode = values._refRegisterCode || '';
      const refRecordId = values._refRecordId || '';
      const refKeyValue = values._refKeyValue || '';
      const candidateKey = getDedupKey(regFields, values);
      let storedDedupKey: string | null = null;
      if (candidateKey && !existingKeys.has(candidateKey) && !seenKeptKeys.has(candidateKey)) {
        storedDedupKey = candidateKey;
        seenKeptKeys.add(candidateKey);
      }
      return {
        id: `rec_${registerId.toLowerCase()}_${stamp}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
        registerId,
        values: {
          ...values,
          _refRegisterCode: refRegisterCode,
          _refRecordId: refRecordId,
          _refKeyValue: refKeyValue,
        },
        createdBy: userName,
        createdAt: now,
        updatedBy: userName,
        updatedAt: now,
        refRegisterCode: refRegisterCode || undefined,
        refRecordId: refRecordId || undefined,
        refKeyValue: refKeyValue || undefined,
        dedupKey: storedDedupKey,
        importBatchId: batchId,
        _synced: true,
      } as RecordItem;
    });

    // Tampilkan optimistis di UI, lalu kirim batch ke database dan tunggu hasil.
    this.applyToCache(new Map(newRecords.map((r) => [r.id, { registerId, record: r }])));
    notifyListeners();

    const ok = await this.trackWrite(
      registerId,
      newRecords.map((r) => r.id),
      db.upsertRecordsToSupabase(newRecords, onProgress)
    );
    if (!ok) {
      this.failAndReload('Gagal menyimpan data impor ke database.');
      return {
        success: false,
        count: 0,
        skipped: 0,
        message: 'Sebagian/semua data gagal disimpan ke database. Data yang sudah tampil akan dimuat ulang dari database.',
      };
    }

    const features = db.getSchemaFeatures();
    if (features.importBatches) {
      const batch: ImportBatch = {
        id: batchId,
        registerId,
        registerCode: reg?.code || registerId,
        fileName: options?.fileName || undefined,
        rowCount: newRecords.length,
        skippedCount: skipped,
        importedBy: userName,
        importedById: user?.id,
        createdAt: now,
        status: 'ACTIVE',
        undoneAt: null,
      };
      const batchOk = await db.insertImportBatchToSupabase(batch);
      if (batchOk) {
        this.state.importBatches = [batch, ...this.state.importBatches];
      } else {
        // Record tetap tersimpan; beri tahu bahwa undo tidak tercatat.
        console.warn('Gagal mencatat riwayat import batch.');
      }
    }

    const dupNote =
      skipped > 0 ? ` (${skipped} baris duplikat dilewati)` : '';
    const idNote = identityFieldKey ? ` Kunci duplikat: ${identityFieldKey}.` : '';
    this.addAuditLog(
      'IMPORT',
      reg?.code || registerId,
      undefined,
      `Impor ${newRecords.length} data ke ${reg?.code || registerId} (${reg?.name || registerId})${dupNote}.${idNote}`
    );
    // Sinkronkan ulang dari database agar status akhir sama persis dengan pusat data.
    await this.hydrate();
    return {
      success: true,
      count: newRecords.length,
      skipped,
      batchId,
      message: `Berhasil mengimpor ${newRecords.length} data ke Register ${reg?.code || registerId} (${reg?.name || registerId}).${dupNote}`,
    };
  }

  // -------------------------------------------------------------------------
  // Riwayat impor & undo
  // -------------------------------------------------------------------------
  getImportBatches(): ImportBatch[] {
    return [...this.state.importBatches].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  /** Hitungan edit per batch untuk label riwayat (kosong bila RPC belum ada). */
  async fetchImportEditedCounts(): Promise<Record<string, number>> {
    if (!db.getSchemaFeatures().egressRpc) return {};
    try {
      return await db.fetchImportEditedCounts();
    } catch (e) {
      console.warn('Gagal memuat hitungan edit impor:', e);
      return {};
    }
  }

  /** Hitungan edit satu batch; null bila gagal diperiksa. */
  async fetchImportBatchEditedCount(batchId: string): Promise<number | null> {
    const batch = this.state.importBatches.find((b) => b.id === batchId);
    if (!batch) return null;
    const since = new Date(new Date(batch.createdAt).getTime() + 60_000).toISOString();
    return db.countEditedInBatch(batchId, since);
  }

  /** Batalkan (soft-delete) seluruh record hasil satu batch impor. */
  async undoImportBatch(batchId: string): Promise<{ success: boolean; count: number; message: string }> {
    const user = this.getCurrentUser();
    if (!user || String(user.role).toUpperCase() !== 'ADMIN') {
      return { success: false, count: 0, message: 'Hanya ADMIN yang dapat membatalkan import.' };
    }

    const batch = this.state.importBatches.find((b) => b.id === batchId);
    if (!batch) {
      return { success: false, count: 0, message: 'Batch impor tidak ditemukan. Muat ulang data lalu coba lagi.' };
    }
    if (batch.status === 'UNDONE') {
      return { success: false, count: 0, message: 'Import ini sudah pernah dibatalkan.' };
    }
    if (!db.getSchemaFeatures().importBatches) {
      return {
        success: false,
        count: 0,
        message: 'Fitur undo belum aktif: jalankan SQL skema terbaru di Supabase SQL Editor.',
      };
    }

    const now = new Date().toISOString();
    // Dihapus langsung di database; tidak perlu mengunduh isi batch.
    const count = await db.softDeleteBatchInSupabase(batchId, user.name);
    if (count === null) {
      this.failAndReload('Gagal membatalkan data impor di database.');
      return {
        success: false,
        count: 0,
        message: 'Gagal membatalkan import di database. Data dimuat ulang dari pusat data.',
      };
    }

    this.state.records = this.state.records.filter((r) => r.importBatchId !== batchId);
    this.markIndexesStale();
    this.touchRegister(batch.registerId);

    const markedOk = await db.markImportBatchUndoneInSupabase(batchId, user.name);
    this.state.importBatches = this.state.importBatches.map((b) =>
      b.id === batchId
        ? { ...b, status: 'UNDONE', undoneBy: user.name, undoneAt: now }
        : b
    );

    this.addAuditLog(
      'DELETE',
      batch.registerCode || batch.registerId,
      batchId,
      `Membatalkan import ${count} data (batch ${batchId}, file ${batch.fileName || '-'}) pada ${batch.registerCode || batch.registerId}`
    );
    await this.hydrate();
    return {
      success: markedOk,
      count,
      message: markedOk
        ? `Import dibatalkan: ${count} data dihapus dari daftar aktif.`
        : `Data berhasil dihapus, tetapi status batch gagal ditandai di database.`,
    };
  }

  updateRecord(
    recordId: string,
    values: Record<string, any>,
    recordHint?: RecordItem
  ): RecordItem | undefined {
    const oldRec = this.state.records.find((r) => r.id === recordId) ?? recordHint;
    if (!oldRec) return undefined;

    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();
    if (oldRec.deletedAt) return undefined;

    // Nomor urut tidak berubah saat edit.
    const lockedNoUrut =
      oldRec.values.no_urut || formatSequenceNumber(oldRec.values._sequence_number || 1);
    const lockedSeqNum =
      oldRec.values._sequence_number || parseInt(String(lockedNoUrut), 10) || 1;

    const refRegisterCode =
      values._refRegisterCode ?? oldRec.refRegisterCode ?? oldRec.values._refRegisterCode ?? '';
    const refRecordId =
      values._refRecordId ?? oldRec.refRecordId ?? oldRec.values._refRecordId ?? '';
    const refKeyValue =
      values._refKeyValue ?? oldRec.refKeyValue ?? oldRec.values._refKeyValue ?? '';

    const regFields = this.getFieldsByRegisterId(oldRec.registerId);
    const newDedupKey = getDedupKey(regFields, { ...oldRec.values, ...values });
    const dedupConflict =
      newDedupKey !== null &&
      this.lightRecords(oldRec.registerId).some(
        (r) => r.id !== recordId && getDedupKey(regFields, r.values) === newDedupKey
      );

    const updatedRecord: RecordItem = {
      ...oldRec,
      values: {
        ...oldRec.values,
        ...values,
        no_urut: lockedNoUrut,
        _sequence_number: lockedSeqNum,
        _refRegisterCode: refRegisterCode,
        _refRecordId: refRecordId,
        _refKeyValue: refKeyValue,
      },
      dedupKey: newDedupKey && !dedupConflict ? newDedupKey : null,
      updatedBy: userName,
      updatedAt: now,
      refRegisterCode: refRegisterCode || undefined,
      refRecordId: refRecordId || undefined,
      refKeyValue: refKeyValue || undefined,
      _synced: true,
    };

    this.applyToCache(
      new Map([[recordId, { registerId: oldRec.registerId, record: updatedRecord }]])
    );
    void this.trackWrite(
      oldRec.registerId,
      [recordId],
      db.upsertRecordToSupabase(updatedRecord)
    ).then((ok) => {
      if (!ok) this.failAndReload('Gagal menyimpan perubahan ke database.');
    });

    const reg = this.getRegisterByCode(oldRec.registerId);
    this.addAuditLog(
      'UPDATE',
      reg?.code || oldRec.registerId,
      recordId,
      `Mengubah data (No. Urut: ${lockedNoUrut}) pada ${reg?.name || oldRec.registerId}`
    );
    notifyListeners();
    return updatedRecord;
  }

  deleteRecord(recordId: string, recordHint?: RecordItem): boolean {
    const idx = this.state.records.findIndex((r) => String(r.id) === String(recordId));
    const targetRec = idx !== -1 ? this.state.records[idx] : recordHint;
    if (!targetRec) return false;

    const user = this.getCurrentUser();
    if (!user || String(user.role).toUpperCase() !== 'ADMIN') return false;

    // Hapus = tandai deleted_at di database (bukan hapus fisik), supaya semua
    // perangkat melihat perubahan yang sama saat menarik data berikutnya.
    const now = new Date().toISOString();
    const marked: RecordItem = {
      ...targetRec,
      deletedAt: now,
      updatedAt: now,
      updatedBy: user.name,
      _synced: true,
    };

    this.applyToCache(
      new Map([[targetRec.id, { registerId: targetRec.registerId, record: null }]])
    );
    this.registerCounts[targetRec.registerId] = Math.max(
      0,
      (this.registerCounts[targetRec.registerId] || 1) - 1
    );
    void this.trackWrite(
      targetRec.registerId,
      [targetRec.id],
      db.upsertRecordToSupabase(marked)
    ).then((ok) => {
      if (!ok) this.failAndReload('Gagal menghapus data di database.');
    });

    const reg = this.getRegisterByCode(targetRec.registerId);
    this.addAuditLog(
      'DELETE',
      reg?.code || targetRec.registerId,
      recordId,
      `Admin ${user.name} menghapus data (No. Urut: ${targetRec.values?.no_urut || '-'}) pada ${reg?.name || targetRec.registerId}`
    );
    notifyListeners();
    return true;
  }

  // -------------------------------------------------------------------------
  // Rekap
  // -------------------------------------------------------------------------
  getRekapConfigs(): RekapColumnConfig[] {
    return this.state.rekap
      .filter((c) => c.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getAllRekapConfigs(): RekapColumnConfig[] {
    return [...this.state.rekap].sort((a, b) => a.displayOrder - b.displayOrder);
  }

  saveRekapConfigs(configs: RekapColumnConfig[]): void {
    const nextIds = new Set(configs.map((c) => c.id));
    const removed = this.state.rekap.filter((c) => !nextIds.has(c.id));

    this.state.rekap = configs;

    void (async () => {
      const okUpsert = await db.upsertRekapConfigsToSupabase(configs);
      const deleteResults = await Promise.all(
        removed.map((c) => db.deleteRekapConfigFromSupabase(c.id))
      );
      if (!okUpsert || deleteResults.some((ok) => !ok)) {
        this.failAndReload('Gagal menyimpan konfigurasi rekap ke database.');
      }
    })();

    this.addAuditLog(
      'REKAP_CONFIG',
      'REKAP',
      undefined,
      'Memperbarui konfigurasi kolom rekap dinamis'
    );
    notifyListeners();
  }

  resetRekapConfigsToDefault(): RekapColumnConfig[] {
    this.saveRekapConfigs(INITIAL_REKAP_CONFIGS);
    this.addAuditLog(
      'REKAP_CONFIG',
      'REKAP',
      undefined,
      'Mengembalikan konfigurasi rekapitulasi ke default official'
    );
    return INITIAL_REKAP_CONFIGS;
  }

  /** Satu halaman rekap: dihitung di database, atau di browser bila RPC belum ada. */
  async queryRekapPage(q: RekapPageQuery): Promise<RekapPageResult> {
    const columns = this.getRekapConfigs();
    if (columns.length === 0) return { rows: [], total: 0, maxRows: 0, source: 'local' };
    const offset = (Math.max(1, q.page) - 1) * q.pageSize;

    if (db.getSchemaFeatures().egressRpc) {
      const res = await db.fetchRekapPageFromSupabase({
        columns,
        search: q.search,
        dateFrom: q.startDate,
        dateTo: q.endDate,
        sort: q.sortMode,
        limit: q.pageSize,
        offset,
      });
      return { ...res, source: 'server' };
    }

    await this.ensureAllRecords();
    if (!this.allRecordsLoaded) throw new Error('Data belum bisa dimuat dari database.');
    const matrix = this.getDynamicRekapMatrix();
    const rows = filterAndSortRekapRows(matrix.rows, q);
    return {
      rows: rows.slice(offset, offset + q.pageSize),
      total: rows.length,
      maxRows: matrix.maxRows,
      source: 'local',
    };
  }

  /** Susun matriks rekap dari cache. Dipakai bila RPC app_rekap_page belum ada. */
  getDynamicRekapMatrix(): {
    columns: RekapColumnConfig[];
    rows: Array<Record<string, string>>;
    maxRows: number;
  } {
    const columns = this.getRekapConfigs();
    if (columns.length === 0) return { columns: [], rows: [], maxRows: 0 };

    const allRecords = this.getAllRecords();
    const recordMap = new Map<string, RecordItem>();
    allRecords.forEach((r) => recordMap.set(String(r.id), r));

    const registerRecordsMap: Record<string, RecordItem[]> = {};
    const allRegisters = this.getRegisters();
    allRegisters.forEach((reg) => {
      const recs = this.getRecords(reg.id);
      registerRecordsMap[reg.id] = recs;
      registerRecordsMap[reg.code] = recs;
    });

    const adj = new Map<string, Set<string>>();
    allRecords.forEach((r) => adj.set(String(r.id), new Set()));

    allRecords.forEach((rec) => {
      const recId = String(rec.id);
      const refRecId =
        rec.refRecordId || rec.values?._refRecordId
          ? String(rec.refRecordId || rec.values?._refRecordId).trim()
          : '';
      if (refRecId && recordMap.has(refRecId) && refRecId !== recId) {
        adj.get(recId)?.add(refRecId);
        adj.get(refRecId)?.add(recId);
      }
    });

    allRecords.forEach((rec) => {
      const recId = String(rec.id);
      const refRegCode =
        rec.refRegisterCode || rec.values?._refRegisterCode
          ? String(rec.refRegisterCode || rec.values?._refRegisterCode).trim()
          : '';
      const refKeyVal =
        rec.refKeyValue || rec.values?._refKeyValue
          ? String(rec.refKeyValue || rec.values?._refKeyValue).toLowerCase().trim()
          : '';

      if (refRegCode && refKeyVal && refKeyVal !== '-') {
        (registerRecordsMap[refRegCode] || []).forEach((tRec) => {
          const tId = String(tRec.id);
          if (tId === recId) return;

          const summary = this.getRecordKeySummary(tRec);
          const tKeyVal = summary.keyVal.toLowerCase().trim();
          const tNoUrut = String(tRec.values?.no_urut || '').toLowerCase().trim();
          const tSeqNum = String(tRec.values?._sequence_number || '').trim();
          const mainKeyField = this.getRegisterMainKeyField(tRec.registerId);
          const tMainVal = String(tRec.values?.[mainKeyField] || '').toLowerCase().trim();

          if (
            tKeyVal === refKeyVal ||
            tNoUrut === refKeyVal ||
            tSeqNum === refKeyVal ||
            (tMainVal && tMainVal === refKeyVal)
          ) {
            adj.get(recId)?.add(tId);
            adj.get(tId)?.add(recId);
          }
        });
      }
    });

    const lpGroups = new Map<string, string[]>();
    allRecords.forEach((rec) => {
      const lp = rec.values?.no_lp;
      if (typeof lp === 'string') {
        const normLp = lp.trim().toLowerCase();
        if (normLp.length > 1 && normLp !== '-' && normLp !== '0' && normLp !== '00') {
          if (!lpGroups.has(normLp)) lpGroups.set(normLp, []);
          lpGroups.get(normLp)!.push(String(rec.id));
        }
      }
    });

    lpGroups.forEach((recIds) => {
      if (recIds.length > 1) {
        for (let i = 0; i < recIds.length; i++) {
          for (let j = i + 1; j < recIds.length; j++) {
            adj.get(recIds[i])?.add(recIds[j]);
            adj.get(recIds[j])?.add(recIds[i]);
          }
        }
      }
    });

    const visited = new Set<string>();
    const components: RecordItem[][] = [];

    allRecords.forEach((rec) => {
      const recId = String(rec.id);
      if (visited.has(recId)) return;

      const comp: RecordItem[] = [];
      const queue: string[] = [recId];
      visited.add(recId);

      while (queue.length > 0) {
        const currId = queue.shift()!;
        const currRec = recordMap.get(currId);
        if (currRec) comp.push(currRec);

        adj.get(currId)?.forEach((nbrId) => {
          if (!visited.has(nbrId)) {
            visited.add(nbrId);
            queue.push(nbrId);
          }
        });
      }

      components.push(comp);
    });

    const regOrderMap: Record<string, number> = {};
    allRegisters.forEach((reg) => {
      regOrderMap[reg.id] = reg.displayOrder;
      regOrderMap[reg.code] = reg.displayOrder;
    });

    const rank = (comp: RecordItem[]) => {
      let order = 999;
      let seq = 999999;
      let date = '9999-99-99';
      comp.forEach((r) => {
        const rOrder = regOrderMap[r.registerId] || 99;
        const rSeq =
          r.values?._sequence_number ?? parseInt(String(r.values?.no_urut || '0'), 10) ?? 999999;
        if (rOrder < order) {
          order = rOrder;
          seq = rSeq;
          date = r.createdAt || '';
        } else if (rOrder === order && rSeq < seq) {
          seq = rSeq;
          date = r.createdAt || '';
        }
      });
      return { order, seq, date };
    };

    components.sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra.order !== rb.order) return ra.order - rb.order;
      if (ra.seq !== rb.seq) return ra.seq - rb.seq;
      return ra.date.localeCompare(rb.date);
    });

    const rows: Array<Record<string, string>> = [];
    components.forEach((comp, idx) => {
      const rowObj: Record<string, string> = { _rowIndex: String(idx + 1) };
      let hasData = false;

      columns.forEach((col) => {
        const matchingRecs = comp.filter((r) => r.registerId === col.sourceRegisterId);
        if (matchingRecs.length > 0) {
          const vals = matchingRecs
            .map((r) => String(r.values?.[col.sourceFieldKey] ?? '').trim())
            .filter((v) => v !== '');
          if (vals.length > 0) {
            rowObj[col.id] = Array.from(new Set(vals)).join(', ');
            hasData = true;
          } else {
            rowObj[col.id] = '-';
          }
        } else {
          rowObj[col.id] = '-';
        }
      });

      if (hasData) rows.push(rowObj);
    });

    return { columns, rows, maxRows: rows.length };
  }

  // -------------------------------------------------------------------------
  // Search & audit
  // -------------------------------------------------------------------------
  /** Pencarian global di database, atau di browser bila RPC belum ada. */
  async searchGlobalRemote(query: string, limit = 100): Promise<GlobalSearchResult> {
    if (!query.trim()) return { results: [], total: 0, truncated: false };
    if (!db.getSchemaFeatures().egressRpc) {
      await this.ensureAllRecords();
      if (!this.allRecordsLoaded) throw new Error('Data belum bisa dimuat dari database.');
      return this.searchGlobal(query, limit);
    }

    const { hits, records, total } = await db.searchRecordsInSupabase(query, limit);
    const labels = new Map(this.state.fields.map((f) => [`${f.registerId}|${f.fieldKey}`, f.fieldLabel]));
    const results = hits.map((h) => {
      const reg = this.getRegisterByCode(h.register_id);
      return {
        registerCode: reg?.code || h.register_id,
        registerName: reg?.name || h.register_id,
        recordId: h.id,
        fieldKey: h.field_key,
        fieldLabel: labels.get(`${h.register_id}|${h.field_key}`) || h.field_key,
        value: h.value,
        recordValues: records[h.id] || {},
      };
    });
    return { results, total, truncated: total > results.length };
  }

  searchGlobal(query: string, limit = 100): GlobalSearchResult {
    const q = query.trim().toLowerCase();
    if (!q) return { results: [], total: 0, truncated: false };

    // Index register & field sekali per pencarian. Versi lama memanggil
    // registers.find() dan allFields.filter() di dalam loop setiap record —
    // dengan ribuan record itu membuat UI membeku di setiap ketikan.
    const regByKey = new Map<string, Register>();
    for (const r of this.state.registers) {
      regByKey.set(r.id, r);
      regByKey.set(r.code, r);
    }
    const fieldsByReg = new Map<string, RegisterField[]>();
    for (const f of this.state.fields) {
      if (!f.isActive) continue;
      const arr = fieldsByReg.get(f.registerId);
      if (arr) arr.push(f);
      else fieldsByReg.set(f.registerId, [f]);
    }

    const results: SearchResult[] = [];
    let total = 0;

    for (const rec of this.getAllRecords()) {
      const reg = regByKey.get(rec.registerId);
      if (!reg || !reg.isActive) continue;
      const fields = fieldsByReg.get(rec.registerId);
      if (!fields) continue;

      for (const field of fields) {
        const val = rec.values[field.fieldKey];
        if (val === undefined || val === null) continue;
        const valStr = String(val);
        if (valStr.toLowerCase().includes(q)) {
          total++;
          if (results.length < limit) {
            results.push({
              registerCode: reg.code,
              registerName: reg.name,
              recordId: rec.id,
              fieldKey: field.fieldKey,
              fieldLabel: field.fieldLabel,
              value: valStr,
              recordValues: rec.values,
            });
          }
        }
      }
    }

    return { results, total, truncated: total > results.length };
  }

  getAuditLogs(): AuditLog[] {
    return [...this.state.audit].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }

  addAuditLog(
    action: AuditLog['action'],
    registerCode: string,
    recordId: string | undefined,
    details: string
  ): void {
    const user = this.getCurrentUser();
    const newLog: AuditLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      userId: user ? user.id : 'usr_system',
      userName: user ? user.name : 'Sistem Portal',
      userRole: user ? user.role : 'USER',
      action,
      registerCode,
      recordId,
      details,
      timestamp: new Date().toISOString(),
    };

    this.state.audit = [newLog, ...this.state.audit].slice(0, 500);
    void db.upsertAuditLogToSupabase(newLog);
  }

  // -------------------------------------------------------------------------
  // Sinkronisasi
  // -------------------------------------------------------------------------
  getDatabaseHealth(): db.DatabaseHealth | null {
    return this.health;
  }

  getSyncState(): SyncState {
    return {
      ...this.sync,
      configured: db.isSupabaseConfigured(),
      pending: 0,
      online: typeof navigator === 'undefined' ? this.sync.online : navigator.onLine && this.sync.online,
    };
  }

  private setSyncError(message: string | null): void {
    this.sync.lastError = message;
    notifyListeners();
  }

  private failAndReload(message: string): void {
    this.sync.lastError = message;
    this.markIndexesStale();
    notifyListeners();
    void this.hydrate();
  }

  /** Muat ulang seluruh state dari Supabase (satu-satunya sumber data). */
  private async hydrate(): Promise<void> {
    const health = await db.checkDatabaseHealth();
    this.health = health;
    this.sync.configured = health.configured;
    this.sync.online = health.reachable;
    this.sync.authReady = health.authReady;

    if (!health.configured) {
      this.sync.lastError = 'Kredensial database belum diatur.';
      notifyListeners();
      return;
    }
    if (!health.reachable) {
      this.sync.lastError = health.error || 'Database tidak dapat dihubungi.';
      notifyListeners();
      return;
    }

    const coreMissing = (['users', 'registers', 'fields', 'records'] as const).filter(
      (t) => !health.tables[t]
    );
    if (coreMissing.length > 0) {
      this.sync.tablesReady = false;
      this.sync.lastError = `Tabel belum dibuat: ${coreMissing.join(', ')}. Jalankan SQL di menu Database & SQL.`;
      notifyListeners();
      return;
    }

    const registers = await db.fetchRegistersFromSupabase();
    if (registers === null) {
      this.sync.lastError = 'Gagal membaca tabel registers.';
      notifyListeners();
      return;
    }

    // Katalog tidak lagi di-seed dari browser: database adalah sumber tunggal.
    if (registers.length === 0) {
      this.sync.tablesReady = false;
      this.sync.lastError =
        'Database belum berisi katalog register. Jalankan SQL instalasi di menu Database & SQL.';
      notifyListeners();
      return;
    }

    const [fields, users, rekap, viewCounts, logs, batches] = await Promise.all([
      db.fetchFieldsFromSupabase(),
      db.fetchUsersFromSupabase(),
      health.tables.rekap_configs ? db.fetchRekapConfigsFromSupabase() : Promise.resolve(null),
      db.fetchRegisterCountsFromSupabase(),
      db.fetchAuditLogsFromSupabase(500),
      health.tables.import_batches ? db.fetchImportBatchesFromSupabase(200) : Promise.resolve(null),
    ]);

    const recordsPage = db.getSchemaFeatures().recordsPage;
    // Jangan pernah menarik seluruh tabel records di hydrate: pada tabel besar
    // (puluhan ribu baris) query itu bisa kena statement timeout dan membuat
    // semua data tampak hilang. Baris dimuat lazy per register saat dibuka
    // lewat ensureRegisterRecords/queryRecordsPage; jumlah per register
    // diambil dari view v_register_stats.
    const legacyRecords: RecordItem[] | null = null;

    this.state = {
      registers,
      fields: fields ?? [],
      users: users ?? [],
      rekap: rekap ?? INITIAL_REKAP_CONFIGS,
      // Mode lazy: cache records yang sudah dimuat dipertahankan, tidak di-reset.
      records:
        recordsPage || legacyRecords === null
          ? this.state.records
          : legacyRecords.filter((r) => !r.deletedAt),
      audit: logs ?? [],
      importBatches: batches ?? [],
    };

    if (this.allRecordsLoaded) {
      this.recomputeRegisterCounts();
    } else {
      this.applyViewCounts(viewCounts);
    }
    if (!recordsPage) {
      this.bumpRecordsVersion();
    }

    this.sync.tablesReady = true;
    this.sync.lastError = null;
    this.sync.lastSyncAt = new Date().toISOString();
    this.initialized = true;
    notifyListeners();
  }

  /**
   * Terapkan perubahan realtime langsung dari payload (tanpa polling dan tanpa
   * menarik ulang seluruh tabel). Hanya tabel katalog kecil yang diambil ulang
   * saat berubah, sekali per burst.
   */
  private handleRealtimeChange(table: db.SupabaseTable, payload: any): void {
    if (!this.sync.tablesReady) return;
    const eventType = String(payload?.eventType || '').toUpperCase();

    if (table === 'records') {
      this.queueRealtimeRecord(eventType, payload?.new, payload?.old);
      return;
    }

    if (table === 'audit_logs') {
      this.applyRealtimeAudit(eventType, payload?.new, payload?.old);
      return;
    }

    this.dirtyTables.add(table);
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.flushDirtyTables();
    }, 800);
  }

  /**
   * Kumpulkan perubahan record. Impor ribuan baris mengirim satu event per
   * baris; tanpa pengelompokan setiap event memuat ulang halaman semua orang.
   */
  private queueRealtimeRecord(eventType: string, newRow: any, oldRow: any): void {
    const row = eventType === 'DELETE' ? oldRow : newRow;
    const id = row?.id;
    if (!id) return;
    const removed = eventType === 'DELETE' || !!row.deleted_at;
    const registerId = String(row.register_id || '');

    const ownUntil = this.ownEchoes.get(id);
    this.ownEchoes.delete(id);
    const isOwn = ownUntil !== undefined && ownUntil > Date.now();

    this.pendingRecords.set(id, { registerId, record: removed ? null : db.mapRecordRow(row) });
    if (!isOwn) this.changedRegisters.add(registerId);

    if (this.recordFlushTimer) return;
    const sinceLast = Date.now() - this.lastRecordFlushAt;
    this.recordFlushTimer = setTimeout(
      () => this.flushRealtimeRecords(),
      Math.max(REALTIME_FIRST_DELAY_MS, REALTIME_MIN_INTERVAL_MS - sinceLast)
    );
  }

  private flushRealtimeRecords(): void {
    this.recordFlushTimer = null;
    this.lastRecordFlushAt = Date.now();
    if (this.pendingRecords.size > 0) {
      this.applyToCache(this.pendingRecords);
      this.pendingRecords = new Map();
      this.sync.lastSyncAt = new Date().toISOString();
    }
    this.ownEchoes.forEach((until, id) => {
      if (until <= Date.now()) this.ownEchoes.delete(id);
    });

    // Tab di latar belakang tidak menarik data; dikejar saat dibuka lagi.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.changedRegisters.size === 0) return;
    this.changedRegisters.forEach((registerId) => this.touchRegister(registerId));
    this.changedRegisters.clear();
    notifyListeners();
    void this.refreshCounts();
  }

  private handleVisible(): void {
    if (this.changedRegisters.size > 0 && !this.recordFlushTimer) this.flushRealtimeRecords();
  }

  private markIndexesStale(): void {
    this.registerIndexes.forEach((index) => {
      index.stale = true;
    });
  }

  private applyRealtimeAudit(eventType: string, newRow: any, oldRow: any): void {
    const id = (eventType === 'DELETE' ? oldRow?.id : newRow?.id) || '';
    if (!id) return;
    if (eventType === 'DELETE') {
      this.state.audit = this.state.audit.filter((l) => l.id !== id);
    } else if (newRow) {
      const log = db.mapAuditLog(newRow);
      this.state.audit = [log, ...this.state.audit.filter((l) => l.id !== id)].slice(0, 500);
    }
    notifyListeners();
  }

  private async refreshCounts(): Promise<void> {
    if (this.allRecordsLoaded) {
      this.recomputeRegisterCounts();
    } else {
      this.applyViewCounts(await db.fetchRegisterCountsFromSupabase());
    }
    notifyListeners();
  }

  private async flushDirtyTables(): Promise<void> {
    if (this.dirtyTables.size === 0) return;
    const tables = Array.from(this.dirtyTables);
    this.dirtyTables.clear();
    const jobs: Promise<void>[] = [];

    for (const table of tables) {
      if (table === 'registers') {
        jobs.push(
          db.fetchRegistersFromSupabase().then((data) => {
            if (data) this.state.registers = data;
          })
        );
      } else if (table === 'fields') {
        jobs.push(
          db.fetchFieldsFromSupabase().then((data) => {
            if (data) this.state.fields = data;
          })
        );
      } else if (table === 'users') {
        jobs.push(
          db.fetchUsersFromSupabase().then((data) => {
            if (data) this.state.users = data;
          })
        );
      } else if (table === 'rekap_configs' && this.health?.tables.rekap_configs) {
        jobs.push(
          db.fetchRekapConfigsFromSupabase().then((data) => {
            if (data) this.state.rekap = data;
          })
        );
      } else if (table === 'import_batches' && this.health?.tables.import_batches) {
        jobs.push(
          db.fetchImportBatchesFromSupabase(200).then((data) => {
            if (data) this.state.importBatches = data;
          })
        );
      }
    }

    await Promise.all(jobs);
    this.sync.lastSyncAt = new Date().toISOString();
    notifyListeners();
  }

  /** Muat ulang penuh (realtime, fokus jendela, tombol Sinkron). */
  async refreshAll(): Promise<void> {
    if (!db.isSupabaseConfigured()) return;
    await this.hydrate();
    // Perubahan bisa terlewat selama terputus: muat ulang halaman yang terbuka.
    this.markIndexesStale();
    this.registersEpoch += 1;
    this.bumpRecordsVersion();
    notifyListeners();
  }

  private setupAutoSyncListeners(): void {
    if (typeof window === 'undefined') return;

    // Tanpa polling: perubahan data masuk lewat Supabase Realtime. Listener
    // jaringan hanya menyegarkan ulang state saat koneksi kembali online.
    window.addEventListener('online', () => {
      this.sync.online = true;
      void this.refreshAll();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.handleVisible();
    });
    window.addEventListener('offline', () => {
      this.sync.online = false;
      notifyListeners();
    });
  }

  async initSupabaseSync(): Promise<void> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (!db.isSupabaseConfigured()) {
        this.sync.configured = false;
        this.sync.lastError = 'Kredensial database belum diatur.';
        notifyListeners();
        return;
      }

      this.setupAutoSyncListeners();

      // Migrasikan data browser lama (jika ada) sebelum hydrate. Supabase tetap
      // menjadi sumber data; blok ini hanya mencegah kehilangan data pengguna
      // dari versi aplikasi yang masih memakai localStorage.
      await this.migrateLegacyDataIfPossible();

      await this.hydrate();

      if (!this.realtimeOff) {
        try {
          this.realtimeOff = db.subscribeSupabaseRealtime((table, payload) =>
            this.handleRealtimeChange(table, payload)
          );
        } catch (e) {
          console.warn('Realtime tidak tersedia; sinkron manual lewat tombol Sinkron:', e);
        }
      }
    })();

    return this.initPromise;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  // -------------------------------------------------------------------------
  // Backup / restore
  // -------------------------------------------------------------------------
  /** Semua data sudah ada di database; tombol ini memuat ulang dari pusat data. */
  async pushAllToSupabase(): Promise<{ success: boolean; message: string }> {
    if (!db.isSupabaseConfigured()) {
      return { success: false, message: 'Database belum terhubung.' };
    }
    await this.refreshAll();
    const totalRecords = this.state.registers.reduce(
      (acc, r) => acc + this.getRegisterRecordCount(r.id),
      0
    );
    return {
      success: true,
      message: `Data dimuat ulang dari database: ${this.state.registers.length} register, ${this.state.fields.length} kolom, ${totalRecords} data.`,
    };
  }

  /** Pulihkan backup JSON langsung ke database. */
  async restoreBackup(payload: {
    registers?: Register[];
    fields?: RegisterField[];
    records?: RecordItem[];
    rekapConfigs?: RekapColumnConfig[];
  }): Promise<{ success: boolean; message: string }> {
    if (!db.isSupabaseConfigured()) {
      return { success: false, message: 'Database belum terhubung.' };
    }

    const registers = Array.isArray(payload.registers) ? payload.registers : [];
    const fields = Array.isArray(payload.fields) ? payload.fields : [];
    const records = Array.isArray(payload.records) ? payload.records : [];
    const rekap = Array.isArray(payload.rekapConfigs) ? payload.rekapConfigs : [];

    const results: boolean[] = [];
    if (registers.length) results.push(await db.upsertRegistersToSupabase(registers));
    if (fields.length) results.push(await db.upsertFieldsToSupabase(fields));
    if (records.length) results.push(await db.upsertRecordsToSupabase(records));
    if (rekap.length) results.push(await db.upsertRekapConfigsToSupabase(rekap));

    await this.refreshAll();

    const ok = results.every(Boolean);
    return {
      success: ok,
      message: ok
        ? `Restore selesai: ${registers.length} register, ${fields.length} kolom, ${records.length} data, ${rekap.length} kolom rekap.`
        : 'Sebagian data gagal dipulihkan ke database.',
    };
  }

  /** Tidak ada data lokal; cukup tarik ulang dari database. */
  resetToDefaultData(): void {
    this.state = emptyState();
    this.loadedRegisterIds = new Set();
    this.registerLoadPromises.clear();
    this.registerIndexes.clear();
    this.allRecordsLoaded = false;
    this.allRecordsPromise = null;
    this.registerCounts = {};
    this.bumpRecordsVersion();
    this.initialized = false;
    notifyListeners();
    void this.hydrate();
  }

  // -------------------------------------------------------------------------
  // Helper referensi antar register (dipakai UI)
  // -------------------------------------------------------------------------
  getRegisterMainKeyField(registerCodeOrId: string): string {
    const reg = this.getRegisterByCode(registerCodeOrId);
    if (!reg) return 'no_lp';
    const fields = this.getFieldsByRegisterId(reg.id);

    if (reg.code === 'B1') return 'no_lp';
    if (reg.code === 'B2') return 'no_tahanan';
    if (reg.code === 'B3') return 'no_spdp';
    if (reg.code === 'B4') return 'no_surat';
    if (reg.code === 'B5') return 'no_penangkapan';

    const keyField = fields.find(
      (f) => f.fieldKey.startsWith('no_') && f.fieldKey !== 'no_urut'
    );
    if (keyField) return keyField.fieldKey;

    const nonSeq = fields.find((f) => f.fieldKey !== 'no_urut');
    return nonSeq ? nonSeq.fieldKey : 'no_urut';
  }

  getRecordKeySummary(record: RecordItem): { keyVal: string; label: string } {
    const mainKeyField = this.getRegisterMainKeyField(record.registerId);
    const keyVal = String(
      record.values[mainKeyField] ||
        record.values['no_lp'] ||
        record.values['no_surat'] ||
        record.values['no_spdp'] ||
        record.values['no_urut'] ||
        '-'
    ).trim();

    const nameVal = String(
      record.values['pelapor'] ||
        record.values['tersangka'] ||
        record.values['korban'] ||
        record.values['nama_pelapor'] ||
        record.values['nama_tahanan'] ||
        record.values['nama_tersangka'] ||
        record.values['nama_terlapor'] ||
        record.values['nama'] ||
        ''
    ).trim();

    const caseVal = String(
      record.values['perkara'] ||
        record.values['tindak_pidana'] ||
        record.values['pasal'] ||
        record.values['keperluan'] ||
        record.values['keterangan'] ||
        ''
    ).trim();

    const shortCase = caseVal.length > 25 ? caseVal.slice(0, 25) + '...' : caseVal;
    let label = `[${keyVal}]`;
    if (nameVal) label += ` ${nameVal}`;
    if (shortCase) label += ` (${shortCase})`;

    return { keyVal, label };
  }
}

export const store = new DataStore();
store.initSupabaseSync();
