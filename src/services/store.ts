import {
  Register,
  RegisterField,
  RecordItem,
  RekapColumnConfig,
  AuditLog,
  Role,
  User,
  SearchResult,
} from '../types';
import { INITIAL_REGISTERS, INITIAL_FIELDS, INITIAL_REKAP_CONFIGS } from '../data/initialData';
import { formatSequenceNumber } from '../utils/sequence';
import * as db from '../lib/supabase';

// ---------------------------------------------------------------------------
// Penyimpanan
//
// Supabase adalah SUMBER KEBENARAN. localStorage hanya cache baca-cepat +
// antrean tulis saat offline. Tidak ada lagi data entri yang di-seed dari
// kode: katalog register/kolom direplikasi ke database sekali saat database
// masih kosong, setelah itu database yang menentukan.
// ---------------------------------------------------------------------------
const STORAGE_KEYS = {
  USERS: 'app_data_users_v4',
  REGISTERS: 'app_data_registers_v1',
  FIELDS: 'app_data_fields_v3',
  RECORDS: 'app_data_records_v3',
  REKAP_CONFIGS: 'app_data_rekap_configs_v1',
  AUDIT_LOGS: 'app_data_audit_logs_v1',
  SESSION: 'app_session_v2',
  QUEUE: 'app_sync_queue_v1',
  TOMB_RECORDS: 'app_tomb_records_v1',
  TOMB_REGISTERS: 'app_tomb_registers_v1',
  TOMB_FIELDS: 'app_tomb_fields_v1',
  TOMB_REKAP: 'app_tomb_rekap_v1',
  TOMB_USERS: 'app_tomb_users_v1',
};

// Kunci lama: sesi login + password plaintext. Dihapus saat boot.
const LEGACY_AUTH_KEYS = ['app_data_current_user_v4', 'app_data_is_auth_v4'];
const LEGACY_TOMBSTONE_RECORDS = 'app_data_deleted_record_ids_v1';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 jam
const POLL_INTERVAL_MS = 20_000;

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

function readKey<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeKey<T>(key: string, value: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error(`Gagal menyimpan ${key}:`, e);
  }
}

// ---------------------------------------------------------------------------
// Tombstone (hapus harus "lengket")
// ---------------------------------------------------------------------------
type Tombstones = Record<string, string>;

function readTombstones(key: string): Tombstones {
  const raw = readKey<Tombstones>(key, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function isMarked(key: string, id: string): boolean {
  return Object.prototype.hasOwnProperty.call(readTombstones(key), String(id));
}

function addMark(key: string, id: string): void {
  const marks = readTombstones(key);
  marks[String(id)] = new Date().toISOString();
  writeKey(key, marks);
}

function clearMark(key: string, id: string): void {
  const marks = readTombstones(key);
  if (Object.prototype.hasOwnProperty.call(marks, String(id))) {
    delete marks[String(id)];
    writeKey(key, marks);
  }
}

// ---------------------------------------------------------------------------
// Antrean tulis (offline / gagal sementara)
// ---------------------------------------------------------------------------
type QueueEntity = 'record' | 'register' | 'field' | 'rekap' | 'user' | 'audit';
type QueueOp = {
  key: string;
  entity: QueueEntity;
  op: 'upsert' | 'delete';
  id: string;
  payload?: any;
  attempts: number;
  error?: string;
  queuedAt: string;
};

type Queue = Record<string, QueueOp>;

function readQueue(): Queue {
  const raw = readKey<Queue>(STORAGE_KEYS.QUEUE, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function writeQueue(q: Queue): void {
  writeKey(STORAGE_KEYS.QUEUE, q);
}

// ---------------------------------------------------------------------------
// Sesi login (tanpa password)
// ---------------------------------------------------------------------------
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
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private flushing = false;
  private pollTimer: any = null;
  private pollTick = 0;
  private refreshTimer: any = null;
  private realtimeOff: (() => void) | null = null;
  private cursor: string | null = null;
  private health: db.DatabaseHealth | null = null;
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
    this.migrateLegacyStorage();
  }

  /** Hapus sesi login lama yang menyimpan objek user + password. */
  private migrateLegacyStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      LEGACY_AUTH_KEYS.forEach((k) => localStorage.removeItem(k));

      const legacy = readKey<Tombstones>(LEGACY_TOMBSTONE_RECORDS, {});
      if (legacy && typeof legacy === 'object' && Object.keys(legacy).length) {
        const merged = { ...legacy, ...readTombstones(STORAGE_KEYS.TOMB_RECORDS) };
        writeKey(STORAGE_KEYS.TOMB_RECORDS, merged);
        localStorage.removeItem(LEGACY_TOMBSTONE_RECORDS);
      }

      // Cache user lama masih membawa password plaintext: bersihkan.
      const cachedUsers = readKey<User[]>(STORAGE_KEYS.USERS, []);
      if (Array.isArray(cachedUsers) && cachedUsers.some((u) => (u as any).password)) {
        writeKey(
          STORAGE_KEYS.USERS,
          cachedUsers.map(({ password, ...rest }) => rest)
        );
      }
    } catch (e) {
      console.warn('Migrasi storage lama gagal:', e);
    }
  }

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------
  getSession(): SessionInfo | null {
    const s = readKey<SessionInfo | null>(STORAGE_KEYS.SESSION, null);
    if (!s || !s.userId || !s.expiresAt) return null;
    if (Date.now() > s.expiresAt) {
      this.clearSession();
      return null;
    }
    return s;
  }

  private clearSession(): void {
    writeKey(STORAGE_KEYS.SESSION, null);
    notifyListeners();
  }

  isAuthenticated(): boolean {
    return this.getSession() !== null;
  }

  getCurrentUser(): User | null {
    const session = this.getSession();
    if (!session) return null;
    const cached = this.getUsers().find((u) => u.id === session.userId);
    if (cached) return cached;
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
    writeKey(STORAGE_KEYS.SESSION, {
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
        message: 'Database Supabase belum terhubung. Hubungi admin sistem.',
      };
    }

    let result = await db.loginWithPassword(login, password);
    if (!result.ok && result.needsMigration) {
      // Masa transisi: database belum menjalankan SQL baru (belum ada RPC).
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
    const users = readKey<User[]>(STORAGE_KEYS.USERS, []);
    const idx = users.findIndex((u) => u.id === user.id);
    if (idx === -1) users.push(user);
    else users[idx] = { ...users[idx], ...user };
    writeKey(STORAGE_KEYS.USERS, users);

    const session: SessionInfo = {
      userId: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      token: randomToken(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    writeKey(STORAGE_KEYS.SESSION, session);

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
    if (!client) return { ok: false, error: 'Database Supabase belum terhubung.' };
    const { data, error } = await client
      .from('users')
      .select('id,name,email,role,nrp,department,password')
      .ilike('email', login)
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        needsMigration: true,
        error:
          'Database belum dimigrasi: kolom password lama sudah dihapus tetapi fungsi app_login belum ada. Jalankan SQL terbaru.',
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
    this.clearSession();
  }

  // -------------------------------------------------------------------------
  // Users (cache; password tidak pernah disimpan di klien)
  // -------------------------------------------------------------------------
  getUsers(): User[] {
    const users = readKey<User[]>(STORAGE_KEYS.USERS, []);
    if (!Array.isArray(users)) return [];
    return users
      .filter((u) => !isMarked(STORAGE_KEYS.TOMB_USERS, u.id))
      .map(({ password, ...rest }) => rest);
  }

  updateUser(userId: string, updatedFields: Partial<User>): boolean {
    const users = readKey<User[]>(STORAGE_KEYS.USERS, []);
    const idx = users.findIndex((u) => u.id === userId);
    if (idx === -1) return false;

    const password = updatedFields.password;
    const { password: _ignored, ...safeFields } = updatedFields;
    users[idx] = { ...users[idx], ...safeFields };
    delete (users[idx] as any).password;
    writeKey(STORAGE_KEYS.USERS, users);

    this.enqueue('user', 'upsert', users[idx].id, users[idx]);
    if (password) void this.setUserPassword(userId, password);

    if (this.getSession()?.userId === userId) this.setCurrentUser(users[idx]);

    this.addAuditLog(
      'UPDATE',
      'USER_SETTING',
      userId,
      `Admin mengubah data${password ? ' & password ' : ' '}akun user: ${users[idx].name} (${users[idx].email})`
    );
    notifyListeners();
    return true;
  }

  /** Set password lewat RPC; password tidak pernah disimpan lokal. */
  async setUserPassword(userId: string, password: string): Promise<boolean> {
    if (!db.isSupabaseConfigured()) return false;
    const ok = await db.setPasswordInSupabase(userId, password);
    if (!ok) this.setSyncError('Gagal mengganti password di database.');
    return ok;
  }

  addUser(newUser: Partial<User>): User {
    const users = readKey<User[]>(STORAGE_KEYS.USERS, []);
    const created: User = {
      id: `usr_${Date.now()}`,
      name: newUser.name || 'User Baru',
      email: (newUser.email || `user_${Date.now()}`).trim(),
      role: newUser.role || 'USER',
      nrp: newUser.nrp || undefined,
      department: newUser.department || undefined,
    };

    users.push(created);
    writeKey(STORAGE_KEYS.USERS, users);
    clearMark(STORAGE_KEYS.TOMB_USERS, created.id);
    this.enqueue('user', 'upsert', created.id, created);
    if (newUser.password) void this.setUserPassword(created.id, newUser.password);

    this.addAuditLog(
      'CREATE',
      'USER_SETTING',
      created.id,
      `Admin membuat akun user baru: ${created.name} (${created.email})`
    );
    notifyListeners();
    return created;
  }

  deleteUser(userId: string): boolean {
    const users = readKey<User[]>(STORAGE_KEYS.USERS, []);
    const target = users.find((u) => u.id === userId);
    if (!target) return false;

    addMark(STORAGE_KEYS.TOMB_USERS, userId);
    writeKey(
      STORAGE_KEYS.USERS,
      users.filter((u) => u.id !== userId)
    );
    this.enqueue('user', 'delete', userId);

    this.addAuditLog(
      'DELETE',
      'USER_SETTING',
      userId,
      `Admin menghapus akun user: ${target.name} (${target.email})`
    );
    notifyListeners();
    return true;
  }

  // -------------------------------------------------------------------------
  // Registers
  // -------------------------------------------------------------------------
  getRegisters(): Register[] {
    const regs = readKey<Register[]>(STORAGE_KEYS.REGISTERS, []);
    if (!Array.isArray(regs)) return [];
    return regs
      .filter((r) => !isMarked(STORAGE_KEYS.TOMB_REGISTERS, r.id || r.code))
      .filter((r) => !isMarked(STORAGE_KEYS.TOMB_REGISTERS, r.code))
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getRegisterByCode(code: string): Register | undefined {
    return this.getRegisters().find((r) => r.code === code || r.id === code);
  }

  updateRegister(codeOrId: string, updatedData: Partial<Register>): boolean {
    const regs = readKey<Register[]>(STORAGE_KEYS.REGISTERS, []);
    const idx = regs.findIndex((r) => r.code === codeOrId || r.id === codeOrId);
    if (idx === -1) return false;

    const oldReg = regs[idx];
    const updatedReg: Register = {
      ...oldReg,
      ...updatedData,
      id: oldReg.id,
      code: updatedData.code ? updatedData.code.trim().toUpperCase() : oldReg.code,
    };

    regs[idx] = updatedReg;
    writeKey(STORAGE_KEYS.REGISTERS, regs);
    this.enqueue('register', 'upsert', updatedReg.id, updatedReg);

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
    const regs = readKey<Register[]>(STORAGE_KEYS.REGISTERS, []);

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
      code: code,
      name: newRegData.name.trim(),
      category: newRegData.category || 'Register Tambahan',
      description: newRegData.description?.trim() || undefined,
      displayOrder: this.getRegisters().length + 1,
      isActive: true,
    };

    regs.push(newReg);
    writeKey(STORAGE_KEYS.REGISTERS, regs);
    clearMark(STORAGE_KEYS.TOMB_REGISTERS, code);

    const newFields: RegisterField[] = [
      { id: `f_${code}_1`, registerId: code, fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_2`, registerId: code, fieldKey: 'no_surat', fieldLabel: 'NO. SURAT / BERKAS / LP', fieldType: 'text', displayOrder: 2, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_3`, registerId: code, fieldKey: 'tanggal', fieldLabel: 'TANGGAL', fieldType: 'date', displayOrder: 3, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_4`, registerId: code, fieldKey: 'nama_subjek', fieldLabel: 'NAMA SUBJEK / TSK / PEMOHON', fieldType: 'text', displayOrder: 4, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_5`, registerId: code, fieldKey: 'keterangan', fieldLabel: 'KETERANGAN', fieldType: 'textarea', displayOrder: 5, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
    ];

    const allFields = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    writeKey(STORAGE_KEYS.FIELDS, [...allFields, ...newFields]);

    this.enqueue('register', 'upsert', newReg.id, newReg);
    newFields.forEach((f) => {
      clearMark(STORAGE_KEYS.TOMB_FIELDS, f.id);
      this.enqueue('field', 'upsert', f.id, f);
    });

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
    const regs = readKey<Register[]>(STORAGE_KEYS.REGISTERS, []);
    const idx = regs.findIndex((r) => r.code === codeOrId || r.id === codeOrId);
    if (idx === -1) return false;

    const reg = regs[idx];
    const regKey = reg.id || reg.code;

    regs.splice(idx, 1);
    writeKey(STORAGE_KEYS.REGISTERS, regs);
    addMark(STORAGE_KEYS.TOMB_REGISTERS, regKey);
    if (reg.code && reg.code !== regKey) addMark(STORAGE_KEYS.TOMB_REGISTERS, reg.code);

    const allFields = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    allFields
      .filter((f) => f.registerId === regKey)
      .forEach((f) => addMark(STORAGE_KEYS.TOMB_FIELDS, f.id));
    writeKey(
      STORAGE_KEYS.FIELDS,
      allFields.filter((f) => f.registerId !== regKey)
    );

    this.enqueue('register', 'delete', regKey);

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
    const found = this.getAllFields()
      .filter((f) => f.registerId === registerId && f.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    if (found.length > 0) return found;

    // Sebelum hydrate pertama selesai, pakai katalog bawaan sebagai tampilan
    // awal. Setelah database termuat, daftar kolom murni berasal dari DB —
    // kolom yang dihapus tidak boleh muncul lagi sebagai "default".
    if (!this.initialized) {
      const initFound = INITIAL_FIELDS.filter(
        (f) => f.registerId === registerId && f.isActive && !isMarked(STORAGE_KEYS.TOMB_FIELDS, f.id)
      );
      if (initFound.length > 0) return initFound;
    }

    return [];
  }

  getAllFields(): RegisterField[] {
    const stored = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    if (!Array.isArray(stored)) return [];
    return stored.filter((f) => !isMarked(STORAGE_KEYS.TOMB_FIELDS, f.id));
  }

  saveFieldsForRegister(registerId: string, fields: RegisterField[]): void {
    const allFields = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    const oldRegFields = allFields.filter((f) => f.registerId === registerId);
    const otherFields = allFields.filter((f) => f.registerId !== registerId);

    const normalized = fields.map((f, idx) => ({
      ...f,
      registerId,
      displayOrder: idx + 1,
      groupHeader: f.groupHeader ? f.groupHeader.trim() : undefined,
    }));

    const newIds = new Set(normalized.map((f) => f.id));
    oldRegFields
      .filter((f) => !newIds.has(f.id))
      .forEach((f) => {
        addMark(STORAGE_KEYS.TOMB_FIELDS, f.id);
        this.enqueue('field', 'delete', f.id);
      });

    writeKey(STORAGE_KEYS.FIELDS, [...otherFields, ...normalized]);
    normalized.forEach((f) => {
      clearMark(STORAGE_KEYS.TOMB_FIELDS, f.id);
      this.enqueue('field', 'upsert', f.id, f);
    });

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
    const allFields = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    const newField: RegisterField = {
      ...field,
      id: `f_${field.registerId}_${Date.now()}`,
    };
    allFields.push(newField);
    writeKey(STORAGE_KEYS.FIELDS, allFields);
    clearMark(STORAGE_KEYS.TOMB_FIELDS, newField.id);
    this.enqueue('field', 'upsert', newField.id, newField);
    notifyListeners();
    return newField;
  }

  updateField(updatedField: RegisterField): void {
    const allFields = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    const idx = allFields.findIndex((f) => f.id === updatedField.id);
    if (idx === -1) return;
    allFields[idx] = updatedField;
    writeKey(STORAGE_KEYS.FIELDS, allFields);
    this.enqueue('field', 'upsert', updatedField.id, updatedField);
    notifyListeners();
  }

  deleteField(fieldId: string): void {
    const allFields = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    addMark(STORAGE_KEYS.TOMB_FIELDS, fieldId);
    writeKey(
      STORAGE_KEYS.FIELDS,
      allFields.filter((f) => f.id !== fieldId)
    );
    this.enqueue('field', 'delete', fieldId);
    notifyListeners();
  }

  // -------------------------------------------------------------------------
  // Records
  // -------------------------------------------------------------------------
  getAllRecords(): RecordItem[] {
    const stored = readKey<RecordItem[]>(STORAGE_KEYS.RECORDS, []);
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (r) => !r.deletedAt && !isMarked(STORAGE_KEYS.TOMB_RECORDS, r.id)
    );
  }

  getRecords(registerId: string): RecordItem[] {
    return this.getAllRecords()
      .filter((r) => r.registerId === registerId)
      .sort((a, b) => {
        const seqA = a.values?._sequence_number ?? parseInt(String(a.values?.no_urut || '0'), 10) ?? 0;
        const seqB = b.values?._sequence_number ?? parseInt(String(b.values?.no_urut || '0'), 10) ?? 0;
        if (seqA !== seqB) return seqA - seqB;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
  }

  getRecordById(recordId: string): RecordItem | undefined {
    return this.getAllRecords().find((r) => r.id === recordId);
  }

  getRegisterNextSequenceNumber(registerId: string): { nextNum: number; formatted: string } {
    const active = this.getAllRecords().filter((r) => r.registerId === registerId);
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
    const allRecords = readKey<RecordItem[]>(STORAGE_KEYS.RECORDS, []);
    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();

    const activeRegRecords = allRecords.filter(
      (r) => r.registerId === registerId && !r.deletedAt && !isMarked(STORAGE_KEYS.TOMB_RECORDS, r.id)
    );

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
      while (existingSeqNums.has(candidate) || existingNoUruts.has(formatSequenceNumber(candidate))) {
        candidate++;
      }
      assignedSeqNum = candidate;
      assignedNoUrut = formatSequenceNumber(assignedSeqNum);
    }

    const refRegisterCode = values._refRegisterCode || '';
    const refRecordId = values._refRecordId || '';
    const refKeyValue = values._refKeyValue || '';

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
      _synced: false,
    };

    allRecords.unshift(newRecord);
    writeKey(STORAGE_KEYS.RECORDS, allRecords);
    clearMark(STORAGE_KEYS.TOMB_RECORDS, newRecord.id);
    this.enqueue('record', 'upsert', newRecord.id, newRecord);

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

  updateRecord(recordId: string, values: Record<string, any>): RecordItem | undefined {
    const allRecords = readKey<RecordItem[]>(STORAGE_KEYS.RECORDS, []);
    const idx = allRecords.findIndex((r) => r.id === recordId);
    if (idx === -1) return undefined;

    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();
    const oldRec = allRecords[idx];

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
      updatedBy: userName,
      updatedAt: now,
      refRegisterCode: refRegisterCode || undefined,
      refRecordId: refRecordId || undefined,
      refKeyValue: refKeyValue || undefined,
      _synced: false,
    };

    allRecords[idx] = updatedRecord;
    writeKey(STORAGE_KEYS.RECORDS, allRecords);
    this.enqueue('record', 'upsert', recordId, updatedRecord);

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

  deleteRecord(recordId: string): boolean {
    const allRecords = readKey<RecordItem[]>(STORAGE_KEYS.RECORDS, []);
    const targetRec = allRecords.find((r) => String(r.id) === String(recordId));
    if (!targetRec) return false;

    const user = this.getCurrentUser();
    if (!user || String(user.role).toUpperCase() !== 'ADMIN') return false;

    // Tombstone ditulis SEBELUM apa pun supaya tidak ada jalur yang bisa
    // memunculkannya lagi (seed, poll, atau reload).
    addMark(STORAGE_KEYS.TOMB_RECORDS, recordId);

    const remaining = allRecords.filter((r) => String(r.id) !== String(recordId));
    writeKey(STORAGE_KEYS.RECORDS, remaining);
    this.enqueue('record', 'delete', recordId);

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
    return this.getAllRekapConfigs()
      .filter((c) => c.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getAllRekapConfigs(): RekapColumnConfig[] {
    const stored = readKey<RekapColumnConfig[]>(STORAGE_KEYS.REKAP_CONFIGS, []);
    if (!Array.isArray(stored)) return [];
    return stored.filter((c) => !isMarked(STORAGE_KEYS.TOMB_REKAP, c.id));
  }

  saveRekapConfigs(configs: RekapColumnConfig[]): void {
    const previous = readKey<RekapColumnConfig[]>(STORAGE_KEYS.REKAP_CONFIGS, []);
    const nextIds = new Set(configs.map((c) => c.id));

    previous
      .filter((c) => !nextIds.has(c.id))
      .forEach((c) => {
        addMark(STORAGE_KEYS.TOMB_REKAP, c.id);
        this.enqueue('rekap', 'delete', c.id);
      });

    writeKey(STORAGE_KEYS.REKAP_CONFIGS, configs);
    configs.forEach((c) => {
      clearMark(STORAGE_KEYS.TOMB_REKAP, c.id);
      this.enqueue('rekap', 'upsert', c.id, c);
    });

    this.addAuditLog('REKAP_CONFIG', 'REKAP', undefined, 'Memperbarui konfigurasi kolom rekap dinamis');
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
  searchGlobal(query: string): SearchResult[] {
    if (!query || query.trim().length === 0) return [];

    const q = query.toLowerCase().trim();
    const registers = this.getRegisters();
    const allFields = this.getAllFields();
    const results: SearchResult[] = [];

    this.getAllRecords().forEach((rec) => {
      const reg = registers.find((r) => r.id === rec.registerId || r.code === rec.registerId);
      if (!reg || !reg.isActive) return;

      allFields
        .filter((f) => f.registerId === rec.registerId && f.isActive)
        .forEach((field) => {
          const val = rec.values[field.fieldKey];
          if (val === undefined || val === null) return;
          const valStr = String(val);
          if (valStr.toLowerCase().includes(q)) {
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
        });
    });

    return results;
  }

  getAuditLogs(): AuditLog[] {
    const logs = readKey<AuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []);
    if (!Array.isArray(logs)) return [];
    return [...logs].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }

  addAuditLog(
    action: AuditLog['action'],
    registerCode: string,
    recordId: string | undefined,
    details: string
  ): void {
    const logs = readKey<AuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []);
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
    logs.unshift(newLog);
    if (logs.length > 500) logs.length = 500;
    writeKey(STORAGE_KEYS.AUDIT_LOGS, logs);
    this.enqueue('audit', 'upsert', newLog.id, newLog);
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
      pending: Object.keys(readQueue()).length,
      online: typeof navigator === 'undefined' ? true : navigator.onLine,
    };
  }

  private setSyncError(message: string | null): void {
    this.sync.lastError = message;
    notifyListeners();
  }

  private enqueue(entity: QueueEntity, op: 'upsert' | 'delete', id: string, payload?: any): void {
    if (!db.isSupabaseConfigured()) return;
    const q = readQueue();
    const key = `${entity}:${id}`;
    q[key] = {
      key,
      entity,
      op,
      id,
      payload,
      attempts: q[key]?.attempts ?? 0,
      queuedAt: new Date().toISOString(),
    };
    writeQueue(q);
    void this.flushQueue();
  }

  async flushQueue(): Promise<void> {
    if (this.flushing || !db.isSupabaseConfigured()) return;
    this.flushing = true;

    let q = readQueue();
    let changed = false;
    let lastError: string | null = null;

    for (const op of Object.values(q)) {
      if (!q[op.key]) continue;
      const result = await this.runOp(op);
      if (result.ok) {
        delete q[op.key];
        changed = true;
      } else {
        op.attempts += 1;
        op.error = result.error;
        lastError = result.error ?? 'Gagal mengirim data.';
      }
    }

    writeQueue(q);
    this.flushing = false;
    this.sync.pending = Object.keys(q).length;
    this.sync.lastError = lastError;
    this.sync.online = this.sync.pending === 0 || !lastError;
    if (changed) this.sync.lastSyncAt = new Date().toISOString();
    notifyListeners();
  }

  private async runOp(op: QueueOp): Promise<{ ok: boolean; error?: string }> {
    try {
      let ok = false;
      switch (op.entity) {
        case 'record':
          ok = op.op === 'delete'
            ? await db.deleteRecordFromSupabase(op.id)
            : await db.upsertRecordToSupabase(op.payload as RecordItem);
          break;
        case 'register':
          ok = op.op === 'delete'
            ? await db.deleteRegisterFromSupabase(op.id)
            : (await db.upsertRegistersToSupabase([op.payload as Register]));
          break;
        case 'field':
          ok = op.op === 'delete'
            ? await db.deleteFieldFromSupabase(op.id)
            : await db.upsertFieldsToSupabase([op.payload as RegisterField]);
          break;
        case 'rekap':
          ok = op.op === 'delete'
            ? await db.deleteRekapConfigFromSupabase(op.id)
            : await db.upsertRekapConfigsToSupabase([op.payload as RekapColumnConfig]);
          break;
        case 'user':
          ok = op.op === 'delete'
            ? await db.deleteUserFromSupabase(op.id)
            : await db.upsertUserToSupabase(op.payload as User);
          break;
        case 'audit':
          ok = await db.upsertAuditLogToSupabase(op.payload as AuditLog);
          break;
      }
      return ok ? { ok } : { ok, error: 'Permintaan ditolak database.' };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Gagal menghubungi database.' };
    }
  }

  /**
   * Muat ulang seluruh state dari Supabase. Database yang menang; antrean
   * lokal (belum terkirim) ditimpa di atasnya supaya edit offline tidak hilang.
   */
  private async hydrate(): Promise<void> {
    const health = await db.checkDatabaseHealth();
    this.health = health;
    this.sync.configured = health.configured;
    this.sync.online = health.reachable;
    this.sync.authReady = health.authReady;

    if (!health.configured) {
      this.sync.lastError = 'Kredensial Supabase belum diatur.';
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

    let registers = await db.fetchRegistersFromSupabase();
    if (registers === null) {
      this.sync.lastError = 'Gagal membaca tabel registers.';
      notifyListeners();
      return;
    }

    if (registers.length === 0) {
      await db.upsertRegistersToSupabase(INITIAL_REGISTERS);
      await db.upsertFieldsToSupabase(INITIAL_FIELDS);
      registers = (await db.fetchRegistersFromSupabase()) || [];
    }

    // Katalog kolom/rekap kosong (instalasi baru atau migrasi parsial):
    // isi sekali dari katalog bawaan, setelah itu DB yang menentukan.
    if (health.counts.fields === 0) {
      await db.upsertFieldsToSupabase(INITIAL_FIELDS);
    }
    if (health.tables.rekap_configs && health.counts.rekap_configs === 0) {
      await db.upsertRekapConfigsToSupabase(INITIAL_REKAP_CONFIGS);
    }

    const [fields, users, rekap, records, logs] = await Promise.all([
      db.fetchFieldsFromSupabase(),
      db.fetchUsersFromSupabase(),
      health.tables.rekap_configs ? db.fetchRekapConfigsFromSupabase() : Promise.resolve(null),
      db.fetchRecordsFromSupabase(),
      db.fetchAuditLogsFromSupabase(500),
    ]);

    if (fields) {
      writeKey(
        STORAGE_KEYS.FIELDS,
        fields.filter((f) => !isMarked(STORAGE_KEYS.TOMB_FIELDS, f.id))
      );
    }
    if (users) {
      writeKey(STORAGE_KEYS.USERS, users);
    }
    if (rekap) {
      writeKey(
        STORAGE_KEYS.REKAP_CONFIGS,
        rekap.filter((c) => !isMarked(STORAGE_KEYS.TOMB_REKAP, c.id))
      );
    } else if (readKey<RekapColumnConfig[]>(STORAGE_KEYS.REKAP_CONFIGS, []).length === 0) {
      // Tabel rekap_configs belum dibuat (SQL belum dijalankan): tetap tampilkan
      // konfigurasi bawaan agar menu rekap berfungsi, tanpa menulis ke database.
      writeKey(STORAGE_KEYS.REKAP_CONFIGS, INITIAL_REKAP_CONFIGS);
    }
    if (records) {
      const cleaned = records.filter(
        (r) => !r.deletedAt && !isMarked(STORAGE_KEYS.TOMB_RECORDS, r.id)
      );
      writeKey(STORAGE_KEYS.RECORDS, cleaned);
      const latest = cleaned.reduce(
        (acc, r) => (r.updatedAt && r.updatedAt > acc ? r.updatedAt : acc),
        ''
      );
      this.cursor = latest || new Date().toISOString();
    }
    if (logs) writeKey(STORAGE_KEYS.AUDIT_LOGS, logs);

    writeKey(
      STORAGE_KEYS.REGISTERS,
      registers.filter(
        (r) =>
          !isMarked(STORAGE_KEYS.TOMB_REGISTERS, r.id) &&
          !isMarked(STORAGE_KEYS.TOMB_REGISTERS, r.code)
      )
    );

    this.applyPendingOverlay();

    this.sync.tablesReady = true;
    this.sync.lastError = null;
    this.sync.lastSyncAt = new Date().toISOString();
    notifyListeners();

    await this.flushQueue();
  }

  /** Timpa cache dengan operasi yang belum terkirim (upsert/delete lokal). */
  private applyPendingOverlay(): void {
    const q = readQueue();
    const ops = Object.values(q);
    if (ops.length === 0) return;

    const records = readKey<RecordItem[]>(STORAGE_KEYS.RECORDS, []);
    const registers = readKey<Register[]>(STORAGE_KEYS.REGISTERS, []);
    const fields = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    const rekap = readKey<RekapColumnConfig[]>(STORAGE_KEYS.REKAP_CONFIGS, []);
    const users = readKey<User[]>(STORAGE_KEYS.USERS, []);

    const upsert = <T extends { id: string }>(list: T[], item: T, front = false): T[] => {
      const idx = list.findIndex((x) => x.id === item.id);
      if (idx === -1) return front ? [item, ...list] : [...list, item];
      const copy = [...list];
      copy[idx] = { ...copy[idx], ...item };
      return copy;
    };

    let nextRecords = records;
    let nextRegisters = registers;
    let nextFields = fields;
    let nextRekap = rekap;
    let nextUsers = users;

    ops.forEach((op) => {
      const isDelete = op.op === 'delete';
      switch (op.entity) {
        case 'record':
          nextRecords = isDelete
            ? nextRecords.filter((r) => r.id !== op.id)
            : upsert(nextRecords, op.payload as RecordItem, true);
          break;
        case 'register':
          nextRegisters = isDelete
            ? nextRegisters.filter((r) => r.id !== op.id)
            : upsert(nextRegisters, op.payload as Register);
          break;
        case 'field':
          nextFields = isDelete
            ? nextFields.filter((f) => f.id !== op.id)
            : upsert(nextFields, op.payload as RegisterField);
          break;
        case 'rekap':
          nextRekap = isDelete
            ? nextRekap.filter((c) => c.id !== op.id)
            : upsert(nextRekap, op.payload as RekapColumnConfig);
          break;
        case 'user':
          nextUsers = isDelete
            ? nextUsers.filter((u) => u.id !== op.id)
            : upsert(nextUsers, op.payload as User);
          break;
        default:
          break;
      }
    });

    writeKey(STORAGE_KEYS.RECORDS, nextRecords);
    writeKey(STORAGE_KEYS.REGISTERS, nextRegisters);
    writeKey(STORAGE_KEYS.FIELDS, nextFields);
    writeKey(STORAGE_KEYS.REKAP_CONFIGS, nextRekap);
    writeKey(STORAGE_KEYS.USERS, nextUsers);
  }

  /** Polling ringan: hanya record yang berubah sejak kursor terakhir. */
  async pollSupabaseData(): Promise<void> {
    if (!db.isSupabaseConfigured() || !this.sync.tablesReady) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.sync.online = false;
      notifyListeners();
      return;
    }

    this.pollTick += 1;
    try {
      const since = this.cursor || new Date(Date.now() - 60_000).toISOString();
      const changed = await db.fetchRecordsSinceSupabase(since);

      if (changed && changed.length > 0) {
        const records = readKey<RecordItem[]>(STORAGE_KEYS.RECORDS, []);
        const map = new Map(records.map((r) => [r.id, r]));
        let touched = false;
        let newest = this.cursor || '';

        changed.forEach((remote) => {
          if (isMarked(STORAGE_KEYS.TOMB_RECORDS, remote.id)) return;
          if (remote.deletedAt) {
            if (map.delete(remote.id)) touched = true;
            return;
          }
          map.set(remote.id, remote);
          touched = true;
          if (remote.updatedAt > newest) newest = remote.updatedAt;
        });

        if (touched) {
          writeKey(STORAGE_KEYS.RECORDS, Array.from(map.values()));
          this.sync.lastSyncAt = new Date().toISOString();
          this.sync.online = true;
        }
        if (newest) this.cursor = newest;
      }

      if (this.pollTick % 5 === 0) {
        const logs = await db.fetchAuditLogsFromSupabase(500);
        if (logs) writeKey(STORAGE_KEYS.AUDIT_LOGS, logs);
      }

      await this.flushQueue();
    } catch (e) {
      console.warn('Poll Supabase gagal:', e);
      this.sync.online = false;
    }
    notifyListeners();
  }

  /** Muat ulang penuh (dipakai realtime, fokus jendela, tombol Sinkron). */
  async refreshAll(): Promise<void> {
    if (!db.isSupabaseConfigured()) return;
    await this.hydrate();
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.hydrate();
    }, 1200);
  }

  private setupAutoSyncListeners(): void {
    if (typeof window === 'undefined') return;

    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => void this.pollSupabaseData(), POLL_INTERVAL_MS);
    }

    const refresh = () => this.scheduleRefresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', () => {
      this.sync.online = true;
      refresh();
    });
    window.addEventListener('offline', () => {
      this.sync.online = false;
      notifyListeners();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refresh();
    });
  }

  async initSupabaseSync(): Promise<void> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (!db.isSupabaseConfigured()) {
        this.sync.configured = false;
        this.sync.lastError = 'Kredensial Supabase belum diatur.';
        notifyListeners();
        return;
      }

      this.setupAutoSyncListeners();
      await this.hydrate();
      this.initialized = true;
      notifyListeners();

      if (!this.realtimeOff) {
        try {
          this.realtimeOff = db.subscribeSupabaseRealtime(() => this.scheduleRefresh());
        } catch (e) {
          console.warn('Realtime tidak tersedia, fallback ke polling:', e);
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
  /** Kirim seluruh cache lokal ke Supabase (pengganti "simpan ke source code"). */
  async pushAllToSupabase(): Promise<{ success: boolean; message: string }> {
    if (!db.isSupabaseConfigured()) {
      return { success: false, message: 'Supabase belum terhubung.' };
    }

    const registers = readKey<Register[]>(STORAGE_KEYS.REGISTERS, []);
    const fields = readKey<RegisterField[]>(STORAGE_KEYS.FIELDS, []);
    const rekap = readKey<RekapColumnConfig[]>(STORAGE_KEYS.REKAP_CONFIGS, []);
    const users = readKey<User[]>(STORAGE_KEYS.USERS, []);
    const records = this.getAllRecords();

    const results = await Promise.all([
      db.upsertRegistersToSupabase(registers),
      db.upsertFieldsToSupabase(fields),
      db.upsertRecordsToSupabase(records),
    ]);

    await Promise.all(users.map((u) => db.upsertUserToSupabase(u)));
    if (this.health?.tables.rekap_configs) await db.upsertRekapConfigsToSupabase(rekap);

    const ok = results.every(Boolean);
    if (ok) {
      this.sync.lastSyncAt = new Date().toISOString();
      this.sync.lastError = null;
    } else {
      this.sync.lastError = 'Sebagian data gagal dikirim ke Supabase.';
    }
    notifyListeners();

    return {
      success: ok,
      message: ok
        ? `Berhasil mengirim ${registers.length} register, ${fields.length} kolom, ${records.length} data, dan ${users.length} akun ke Supabase.`
        : 'Sebagian data gagal dikirim. Periksa menu Database & SQL.',
    };
  }

  /** Pulihkan backup JSON langsung ke Supabase + cache. */
  async restoreBackup(payload: {
    registers?: Register[];
    fields?: RegisterField[];
    records?: RecordItem[];
    rekapConfigs?: RekapColumnConfig[];
  }): Promise<{ success: boolean; message: string }> {
    if (!db.isSupabaseConfigured()) {
      return { success: false, message: 'Supabase belum terhubung.' };
    }

    const registers = Array.isArray(payload.registers) ? payload.registers : [];
    const fields = Array.isArray(payload.fields) ? payload.fields : [];
    const records = Array.isArray(payload.records) ? payload.records : [];
    const rekap = Array.isArray(payload.rekapConfigs) ? payload.rekapConfigs : [];

    if (registers.length) {
      writeKey(STORAGE_KEYS.REGISTERS, registers);
      await db.upsertRegistersToSupabase(registers);
    }
    if (fields.length) {
      writeKey(STORAGE_KEYS.FIELDS, fields);
      await db.upsertFieldsToSupabase(fields);
    }
    if (records.length) {
      writeKey(STORAGE_KEYS.RECORDS, records);
      await db.upsertRecordsToSupabase(records);
    }
    if (rekap.length) {
      writeKey(STORAGE_KEYS.REKAP_CONFIGS, rekap);
      await db.upsertRekapConfigsToSupabase(rekap);
    }

    this.sync.lastSyncAt = new Date().toISOString();
    notifyListeners();
    return {
      success: true,
      message: `Restore selesai: ${registers.length} register, ${fields.length} kolom, ${records.length} data, ${rekap.length} kolom rekap.`,
    };
  }

  /** Hanya membersihkan cache browser; database tidak disentuh. */
  resetToDefaultData(): void {
    if (typeof localStorage === 'undefined') return;
    [STORAGE_KEYS.REGISTERS, STORAGE_KEYS.FIELDS, STORAGE_KEYS.RECORDS, STORAGE_KEYS.REKAP_CONFIGS, STORAGE_KEYS.AUDIT_LOGS, STORAGE_KEYS.USERS].forEach(
      (k) => localStorage.removeItem(k)
    );
    notifyListeners();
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

    const keyField = fields.find((f) => f.fieldKey.startsWith('no_') && f.fieldKey !== 'no_urut');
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
