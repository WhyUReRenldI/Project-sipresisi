import {
  Register,
  RegisterField,
  RecordItem,
  RekapColumnConfig,
  AuditLog,
  User,
  SearchResult,
} from '../types';
import {
  INITIAL_REGISTERS,
  INITIAL_FIELDS,
  INITIAL_RECORDS,
  INITIAL_REKAP_CONFIGS,
  INITIAL_USERS,
} from '../data/initialData';
import { formatSequenceNumber } from '../utils/sequence';
import {
  isSupabaseConfigured,
  fetchRecordsFromSupabase,
  fetchAuditLogsFromSupabase,
  fetchUsersFromSupabase,
  fetchRegistersFromSupabase,
  fetchFieldsFromSupabase,
  fetchRekapConfigsFromSupabase,
  syncRecordToSupabase,
  syncRecordsToSupabase,
  deleteRecordFromSupabase,
  deleteRecordsForRegisterFromSupabase,
  syncAuditLogToSupabase,
  syncUserToSupabase,
  syncUsersToSupabase,
  deleteUserFromSupabase,
  syncRegisterToSupabase,
  syncRegistersToSupabase,
  deleteRegisterFromSupabase,
  syncFieldsToSupabase,
  deleteFieldFromSupabase,
  deleteFieldsForRegisterFromSupabase,
  syncRekapConfigsToSupabase,
  deleteRekapConfigFromSupabase,
  subscribeSupabaseRealtime,
} from '../lib/supabase';
import { migrateLegacyLocalStorageToSupabase } from '../lib/legacyMigration';

// The auth session id is the ONLY thing kept in the browser (sessionStorage).
// It is cleared when the tab closes. Business data is never stored locally.
const SESSION_USER_KEY = 'sipresisi_session_user_id';

type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribeStore(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

function buildDefaultFields(registerId: string): RegisterField[] {
  return [
    { id: `f_${registerId}_1`, registerId, fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
    { id: `f_${registerId}_2`, registerId, fieldKey: 'no_surat', fieldLabel: 'NO. SURAT / BERKAS / LP', fieldType: 'text', displayOrder: 2, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
    { id: `f_${registerId}_3`, registerId, fieldKey: 'tanggal', fieldLabel: 'TANGGAL', fieldType: 'date', displayOrder: 3, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
    { id: `f_${registerId}_4`, registerId, fieldKey: 'nama_subjek', fieldLabel: 'NAMA SUBJEK / TSK / PEMOHON', fieldType: 'text', displayOrder: 4, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
    { id: `f_${registerId}_5`, registerId, fieldKey: 'uraian', fieldLabel: 'URAIAN / KASUS / PERKARA', fieldType: 'text', displayOrder: 5, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
    { id: `f_${registerId}_6`, registerId, fieldKey: 'keterangan', fieldLabel: 'KETERANGAN', fieldType: 'textarea', displayOrder: 6, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
  ];
}

interface RemoteData {
  users: User[];
  registers: Register[];
  fields: RegisterField[];
  records: RecordItem[];
  rekapConfigs: RekapColumnConfig[];
  auditLogs: AuditLog[];
}

/**
 * Supabase-backed application store.
 *
 * Supabase is the single source of truth. The store keeps an in-memory cache so
 * existing synchronous getters continue to work, and every mutation is written
 * straight to Supabase. localStorage is never used as a database.
 */
class DataStore {
  private users: User[] = [];
  private registers: Register[] = [];
  private fields: RegisterField[] = [];
  private records: RecordItem[] = [];
  private rekapConfigs: RekapColumnConfig[] = [];
  private auditLogs: AuditLog[] = [];

  private currentUserId: string | null = null;
  private ready = false;
  private usingFallback = false;
  private syncError: string | null = null;

  private initializing: Promise<void> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private realtimeUnsub: (() => void) | null = null;
  private pendingWrites = 0;
  private refreshQueued = false;
  private mutationVersion = 0;

  // -------------------------------------------------------------------------
  // Lifecycle / status
  // -------------------------------------------------------------------------

  isReady(): boolean {
    return this.ready;
  }

  isUsingFallback(): boolean {
    return this.usingFallback;
  }

  getSyncError(): string | null {
    return this.syncError;
  }

  async initialize(): Promise<void> {
    if (this.ready) return;
    if (!this.initializing) {
      this.initializing = this.doInitialize();
    }
    return this.initializing;
  }

  private async doInitialize(): Promise<void> {
    this.currentUserId = this.readSessionUserId();

    if (!isSupabaseConfigured()) {
      this.loadBundledFallback();
      this.usingFallback = true;
      this.syncError =
        'Supabase belum dikonfigurasi. Atur VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY, lalu jalankan migration SQL.';
      this.ready = true;
      notifyListeners();
      this.initializing = null;
      return;
    }

    try {
      let data = await this.fetchRemoteData();

      // One-time migration from the legacy localStorage database. Only runs
      // when Supabase is still completely empty, so remote data is safe.
      const isCompletelyEmpty =
        data.users.length === 0 &&
        data.registers.length === 0 &&
        data.fields.length === 0 &&
        data.records.length === 0;

      if (isCompletelyEmpty) {
        const migrated = await migrateLegacyLocalStorageToSupabase();
        if (migrated) {
          data = await this.fetchRemoteData();
        }
      }

      // First-run bootstrap from the bundled default dataset.
      const isFreshDatabase =
        data.users.length === 0 && data.registers.length === 0 && data.records.length === 0;

      if (isFreshDatabase) {
        // registers must exist before fields (foreign key), so seed in stages.
        await Promise.all([
          syncUsersToSupabase(INITIAL_USERS),
          syncRegistersToSupabase(INITIAL_REGISTERS),
        ]);
        await Promise.all([
          syncFieldsToSupabase(INITIAL_FIELDS),
          syncRekapConfigsToSupabase(INITIAL_REKAP_CONFIGS),
          syncRecordsToSupabase(INITIAL_RECORDS),
        ]);
        data = {
          users: INITIAL_USERS,
          registers: INITIAL_REGISTERS,
          fields: INITIAL_FIELDS,
          records: INITIAL_RECORDS,
          rekapConfigs: INITIAL_REKAP_CONFIGS,
          auditLogs: [],
        };
      } else {
        // Repair partially seeded tables without touching existing rows.
        if (data.users.length === 0) {
          await syncUsersToSupabase(INITIAL_USERS);
          data.users = INITIAL_USERS;
        }
        if (data.registers.length === 0) {
          await syncRegistersToSupabase(INITIAL_REGISTERS);
          data.registers = INITIAL_REGISTERS;
        }
        if (data.fields.length === 0) {
          await syncFieldsToSupabase(INITIAL_FIELDS);
          data.fields = INITIAL_FIELDS;
        }
        if (data.rekapConfigs.length === 0) {
          await syncRekapConfigsToSupabase(INITIAL_REKAP_CONFIGS);
          data.rekapConfigs = INITIAL_REKAP_CONFIGS;
        }
      }

      this.applyRemoteData(data);
      this.usingFallback = false;
      this.syncError = null;
      this.startRealtime();
      this.startPolling();
    } catch (err) {
      console.error('Supabase initialization failed:', err);
      this.loadBundledFallback();
      this.usingFallback = true;
      this.syncError =
        'Gagal terhubung ke Supabase. Pastikan URL/Key benar dan migration SQL sudah dijalankan.';
    } finally {
      this.ready = true;
      this.initializing = null;
      notifyListeners();
    }
  }

  /** Re-fetch everything from Supabase and update the in-memory cache. */
  async refresh(): Promise<void> {
    if (!isSupabaseConfigured()) return;

    // Do not overwrite optimistic state while writes are still in flight.
    if (this.pendingWrites > 0) {
      this.refreshQueued = true;
      return;
    }

    const versionAtStart = this.mutationVersion;

    try {
      const data = await this.fetchRemoteData();

      // A local mutation happened while fetching; discard this snapshot and
      // fetch again so optimistic changes are not lost.
      if (this.mutationVersion !== versionAtStart) {
        this.scheduleRefresh(300);
        return;
      }

      const changed = this.applyRemoteData(data);
      if (changed) {
        this.syncError = null;
        notifyListeners();
      }
    } catch (err) {
      console.error('Supabase refresh failed:', err);
    }
  }

  private scheduleRefresh(delay = 300): void {
    if (!isSupabaseConfigured()) return;
    if (this.pendingWrites > 0) {
      this.refreshQueued = true;
      return;
    }
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.refresh();
    }, delay);
  }

  private startRealtime(): void {
    if (this.realtimeUnsub) return;
    this.realtimeUnsub = subscribeSupabaseRealtime(() => this.scheduleRefresh());
  }

  private startPolling(): void {
    if (typeof window === 'undefined' || this.pollTimer) return;
    // Realtime is primary; polling is a safety net for missed events.
    this.pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void this.refresh();
    }, 15000);

    window.addEventListener('focus', () => void this.refresh());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.refresh();
    });
  }

  /** Keep old name used by the setup modal: connect + initial sync. */
  async initSupabaseSync(): Promise<void> {
    this.ready = false;
    this.initializing = null;
    notifyListeners();
    await this.initialize();
    await this.refresh();
  }

  /** Kept for backwards compatibility with the setup modal. */
  async pollSupabaseData(): Promise<void> {
    await this.refresh();
  }

  private async fetchRemoteData(): Promise<RemoteData> {
    const [users, registers, fields, records, rekapConfigs, auditLogs] = await Promise.all([
      fetchUsersFromSupabase(),
      fetchRegistersFromSupabase(),
      fetchFieldsFromSupabase(),
      fetchRecordsFromSupabase(),
      fetchRekapConfigsFromSupabase(),
      fetchAuditLogsFromSupabase(),
    ]);

    if (users === null || registers === null || fields === null || records === null) {
      throw new Error(
        'Tabel Supabase tidak lengkap. Jalankan migration SQL (users, registers, fields, records).'
      );
    }

    return {
      users,
      registers,
      fields,
      // Ignore legacy rows that older builds stored inside the records table.
      records: records.filter((r) => !String(r.registerId).startsWith('_sys_')),
      // These tables may be missing on older deployments; degrade gracefully.
      rekapConfigs: rekapConfigs ?? [],
      auditLogs: auditLogs ?? [],
    };
  }

  private applyRemoteData(data: RemoteData): boolean {
    let changed =
      JSON.stringify(this.users) !== JSON.stringify(data.users) ||
      JSON.stringify(this.registers) !== JSON.stringify(data.registers) ||
      JSON.stringify(this.fields) !== JSON.stringify(data.fields) ||
      JSON.stringify(this.records) !== JSON.stringify(data.records) ||
      JSON.stringify(this.rekapConfigs) !== JSON.stringify(data.rekapConfigs) ||
      JSON.stringify(this.auditLogs) !== JSON.stringify(data.auditLogs);

    this.users = data.users;
    this.registers = data.registers;
    this.fields = data.fields;
    this.records = data.records;
    this.rekapConfigs = data.rekapConfigs;
    this.auditLogs = data.auditLogs;

    // If the signed-in account was removed remotely, end the session.
    if (this.currentUserId && !this.users.some((u) => u.id === this.currentUserId)) {
      this.currentUserId = null;
      this.writeSessionUserId(null);
      changed = true;
    }

    return changed;
  }

  private loadBundledFallback(): void {
    this.users = INITIAL_USERS;
    this.registers = INITIAL_REGISTERS;
    this.fields = INITIAL_FIELDS;
    this.records = INITIAL_RECORDS;
    this.rekapConfigs = INITIAL_REKAP_CONFIGS;
    this.auditLogs = [];
  }

  // Best-effort write-through. Optimistic UI stays, and a failed write triggers
  // a refresh so the UI converges back to the authoritative Supabase state.
  private persistWrite(task: Promise<boolean>, label: string): void {
    if (!isSupabaseConfigured()) return;

    this.pendingWrites += 1;
    this.mutationVersion += 1;

    void task
      .then((ok) => {
        if (!ok) {
          this.syncError = `Gagal menyimpan ${label} ke Supabase.`;
          notifyListeners();
          this.scheduleRefresh(1000);
        }
      })
      .catch((err) => {
        console.error(`Failed to persist ${label}:`, err);
        this.syncError = `Gagal menyimpan ${label} ke Supabase.`;
        notifyListeners();
        this.scheduleRefresh(1000);
      })
      .finally(() => {
        this.pendingWrites = Math.max(0, this.pendingWrites - 1);
        if (this.pendingWrites === 0 && this.refreshQueued) {
          this.refreshQueued = false;
          this.scheduleRefresh(150);
        }
      });
  }

  // -------------------------------------------------------------------------
  // Session
  // -------------------------------------------------------------------------

  private readSessionUserId(): string | null {
    try {
      if (typeof sessionStorage === 'undefined') return null;
      return sessionStorage.getItem(SESSION_USER_KEY);
    } catch {
      return null;
    }
  }

  private writeSessionUserId(id: string | null): void {
    try {
      if (typeof sessionStorage === 'undefined') return;
      if (id) sessionStorage.setItem(SESSION_USER_KEY, id);
      else sessionStorage.removeItem(SESSION_USER_KEY);
    } catch {
      // ignore
    }
  }

  isAuthenticated(): boolean {
    return this.getCurrentUser() !== null;
  }

  getCurrentUser(): User | null {
    if (!this.currentUserId) return null;
    return this.users.find((u) => u.id === this.currentUserId) || null;
  }

  setCurrentUser(user: User): void {
    this.currentUserId = user.id;
    this.writeSessionUserId(user.id);
    notifyListeners();
  }

  login(email: string, password?: string): { success: boolean; message: string; user?: User } {
    const targetUser = this.users.find(
      (u) => u.email.toLowerCase().trim() === email.toLowerCase().trim()
    );

    if (!targetUser) {
      return { success: false, message: 'Username tidak terdaftar dalam sistem!' };
    }

    if (password && targetUser.password && password !== targetUser.password) {
      return { success: false, message: 'Kata sandi / Password salah!' };
    }

    this.setCurrentUser(targetUser);
    this.addAuditLog(
      'CREATE',
      'AUTH',
      targetUser.id,
      `User ${targetUser.name} (${targetUser.role}) berhasil masuk ke dalam sistem.`
    );

    return { success: true, message: 'Berhasil login!', user: targetUser };
  }

  loginAsUser(user: User): void {
    this.setCurrentUser(user);
    this.addAuditLog(
      'CREATE',
      'AUTH',
      user.id,
      `User ${user.name} (${user.role}) berhasil masuk melalui Quick Login Demo.`
    );
  }

  logout(): void {
    const currentUser = this.getCurrentUser();
    if (currentUser) {
      this.addAuditLog(
        'DELETE',
        'AUTH',
        currentUser.id,
        `User ${currentUser.name} keluar dari sistem.`
      );
    }
    this.currentUserId = null;
    this.writeSessionUserId(null);
    notifyListeners();
  }

  // -------------------------------------------------------------------------
  // Users
  // -------------------------------------------------------------------------

  getUsers(): User[] {
    return [...this.users];
  }

  updateUser(userId: string, updatedFields: Partial<User>): boolean {
    const idx = this.users.findIndex((u) => u.id === userId);
    if (idx === -1) return false;

    const updated = { ...this.users[idx], ...updatedFields };
    this.users[idx] = updated;
    notifyListeners();

    this.persistWrite(syncUserToSupabase(updated), 'data user');

    this.addAuditLog(
      'UPDATE',
      'USER_SETTING',
      userId,
      `Admin mengubah data/password akun user: ${updated.name} (${updated.email})`
    );

    return true;
  }

  addUser(newUser: Partial<User>): User {
    const baseEmail = (newUser.email || `user_${Date.now()}`).trim();
    const emailTaken = this.users.some(
      (u) => u.email.toLowerCase().trim() === baseEmail.toLowerCase()
    );

    const created: User = {
      id: `usr_${Date.now()}`,
      name: newUser.name || 'User Baru',
      email: emailTaken ? `${baseEmail}_${Date.now()}` : baseEmail,
      role: newUser.role || 'USER',
      nrp: newUser.nrp || '8500000',
      department: newUser.department || 'Petugas Operator Reskrim',
      password: newUser.password || 'user123',
    };

    this.users.push(created);
    notifyListeners();

    this.persistWrite(syncUserToSupabase(created), 'akun user baru');

    this.addAuditLog(
      'CREATE',
      'USER_SETTING',
      created.id,
      `Admin membuat akun user baru: ${created.name} (${created.email})`
    );

    return created;
  }

  deleteUser(userId: string): boolean {
    const target = this.users.find((u) => u.id === userId);
    if (!target) return false;

    this.users = this.users.filter((u) => u.id !== userId);
    if (this.currentUserId === userId) {
      this.currentUserId = null;
      this.writeSessionUserId(null);
    }
    notifyListeners();

    this.persistWrite(deleteUserFromSupabase(userId), 'penghapusan user');

    this.addAuditLog(
      'DELETE',
      'USER_SETTING',
      userId,
      `Admin menghapus akun user: ${target.name} (${target.email})`
    );

    return true;
  }

  // -------------------------------------------------------------------------
  // Registers
  // -------------------------------------------------------------------------

  getRegisters(): Register[] {
    return [...this.registers].sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getRegisterByCode(code: string): Register | undefined {
    return this.registers.find((r) => r.code === code || r.id === code);
  }

  updateRegister(codeOrId: string, updatedData: Partial<Register>): boolean {
    const idx = this.registers.findIndex(
      (r) => r.code === codeOrId || r.id === codeOrId
    );
    if (idx === -1) return false;

    const oldReg = this.registers[idx];
    const updatedReg: Register = {
      ...oldReg,
      ...updatedData,
      id: oldReg.id,
      code: updatedData.code ? updatedData.code.trim().toUpperCase() : oldReg.code,
    };

    this.registers[idx] = updatedReg;
    notifyListeners();

    this.persistWrite(syncRegisterToSupabase(updatedReg), 'data register');

    this.addAuditLog(
      'UPDATE',
      updatedReg.code,
      undefined,
      `Mengubah nama/detail register ${updatedReg.code}: "${oldReg.name}" -> "${updatedReg.name}"`
    );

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
      const rCodes = this.registers
        .map((r) => r.code)
        .filter((c) => /^R\d+$/i.test(c))
        .map((c) => parseInt(c.replace(/^R/i, ''), 10))
        .filter((num) => !isNaN(num));

      const maxR = rCodes.length > 0 ? Math.max(...rCodes) : 37;
      code = `R${maxR + 1}`;
    }

    if (this.registers.some((r) => r.code === code || r.id === code)) {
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
      displayOrder: this.registers.length + 1,
      isActive: true,
    };

    const newFields: RegisterField[] = buildDefaultFields(code).map((f, idx) => ({
      ...f,
      displayOrder: idx + 1,
    }));

    this.registers.push(newReg);
    this.fields.push(...newFields);
    notifyListeners();

    // Serialize: the register row must exist before its fields (FK).
    this.persistWrite(
      syncRegisterToSupabase(newReg).then((ok) =>
        ok ? syncFieldsToSupabase(newFields) : false
      ),
      'register baru'
    );

    this.addAuditLog(
      'CREATE',
      code,
      undefined,
      `Menambahkan buku register baru [${code}]: "${newReg.name}"`
    );

    return { success: true, register: newReg };
  }

  deleteRegister(codeOrId: string): boolean {
    const reg = this.registers.find((r) => r.code === codeOrId || r.id === codeOrId);
    if (!reg) return false;

    this.registers = this.registers.filter((r) => r.id !== reg.id);
    this.fields = this.fields.filter((f) => f.registerId !== reg.id);
    this.records = this.records.filter((r) => r.registerId !== reg.id);
    notifyListeners();

    // Fields cascade in the DB, but delete them explicitly for older schemas.
    this.persistWrite(deleteRecordsForRegisterFromSupabase(reg.id), 'data register');
    this.persistWrite(deleteFieldsForRegisterFromSupabase(reg.id), 'kolom register');
    this.persistWrite(deleteRegisterFromSupabase(reg.id), 'penghapusan register');

    this.addAuditLog(
      'DELETE',
      reg.code,
      undefined,
      `Menghapus buku register [${reg.code}]: "${reg.name}"`
    );

    return true;
  }

  // -------------------------------------------------------------------------
  // Fields / columns
  // -------------------------------------------------------------------------

  getAllFields(): RegisterField[] {
    return [...this.fields];
  }

  getFieldsByRegisterId(registerId: string): RegisterField[] {
    const found = this.fields
      .filter((f) => f.registerId === registerId && f.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);

    if (found.length > 0) return found;

    const bundled = INITIAL_FIELDS.filter(
      (f) => f.registerId === registerId && f.isActive
    );
    if (bundled.length > 0) return [...bundled].sort((a, b) => a.displayOrder - b.displayOrder);

    return buildDefaultFields(registerId);
  }

  saveFieldsForRegister(registerId: string, fields: RegisterField[]): void {
    const oldRegFields = this.fields.filter((f) => f.registerId === registerId);

    const normalized = fields.map((f, idx) => ({
      ...f,
      registerId,
      displayOrder: idx + 1,
      groupHeader: f.groupHeader ? f.groupHeader.trim() : undefined,
    }));

    const newIds = new Set(normalized.map((f) => f.id));
    const removed = oldRegFields.filter((f) => !newIds.has(f.id));

    this.fields = [
      ...this.fields.filter((f) => f.registerId !== registerId),
      ...normalized,
    ];
    notifyListeners();

    this.persistWrite(syncFieldsToSupabase(normalized), 'struktur kolom');
    removed.forEach((f) => {
      this.persistWrite(deleteFieldFromSupabase(f.id), 'penghapusan kolom');
    });

    this.addAuditLog(
      'REKAP_CONFIG',
      registerId,
      undefined,
      `Memperbarui struktur ${fields.length} kolom untuk Register ${registerId}`
    );
  }

  resetFieldsToDefault(registerId: string): RegisterField[] {
    const bundled = INITIAL_FIELDS.filter((f) => f.registerId === registerId);
    const targetFields =
      bundled.length > 0
        ? [...bundled].sort((a, b) => a.displayOrder - b.displayOrder)
        : buildDefaultFields(registerId);

    this.saveFieldsForRegister(registerId, targetFields);
    return targetFields;
  }

  addField(field: Omit<RegisterField, 'id'>): RegisterField {
    const newField: RegisterField = {
      ...field,
      id: `f_${field.registerId}_${Date.now()}`,
    };

    this.fields.push(newField);
    notifyListeners();

    this.persistWrite(syncFieldsToSupabase([newField]), 'kolom baru');
    return newField;
  }

  updateField(updatedField: RegisterField): void {
    const idx = this.fields.findIndex((f) => f.id === updatedField.id);
    if (idx === -1) return;

    this.fields[idx] = updatedField;
    notifyListeners();

    this.persistWrite(syncFieldsToSupabase([updatedField]), 'kolom');
  }

  deleteField(fieldId: string): void {
    this.fields = this.fields.filter((f) => f.id !== fieldId);
    notifyListeners();

    this.persistWrite(deleteFieldFromSupabase(fieldId), 'penghapusan kolom');
  }

  // -------------------------------------------------------------------------
  // Records
  // -------------------------------------------------------------------------

  // Helper to find the main key field name for a register.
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

  getAllRecords(): RecordItem[] {
    return [...this.records];
  }

  getRecords(registerId: string): RecordItem[] {
    return this.records
      .filter((r) => r.registerId === registerId && !r.deletedAt)
      .sort((a, b) => {
        const seqA =
          a.values?._sequence_number ??
          parseInt(String(a.values?.no_urut || '0'), 10) ??
          0;
        const seqB =
          b.values?._sequence_number ??
          parseInt(String(b.values?.no_urut || '0'), 10) ??
          0;
        if (seqA !== seqB) return seqA - seqB;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
  }

  getRecordById(recordId: string): RecordItem | undefined {
    return this.records.find((r) => r.id === recordId && !r.deletedAt);
  }

  // Sequence counter management (gap filling, smallest available number first)
  getRegisterNextSequenceNumber(registerId: string): {
    nextNum: number;
    formatted: string;
  } {
    const activeRegRecords = this.records.filter(
      (r) => r.registerId === registerId && !r.deletedAt
    );

    const usedSeqNums = new Set<number>();
    let minVal = Infinity;

    activeRegRecords.forEach((rec) => {
      const rawSeq = rec.values?._sequence_number;
      let parsed = typeof rawSeq === 'number' && !isNaN(rawSeq) ? rawSeq : 0;

      if (!parsed && rec.values?.no_urut) {
        parsed = parseInt(String(rec.values.no_urut).trim(), 10);
      }

      if (parsed && !isNaN(parsed) && parsed > 0) {
        usedSeqNums.add(parsed);
        if (parsed < minVal) minVal = parsed;
      }
    });

    if (usedSeqNums.size === 0) {
      return { nextNum: 1, formatted: formatSequenceNumber(1) };
    }

    const startNum = minVal > 10 ? minVal : 1;
    let candidate = startNum;

    while (usedSeqNums.has(candidate)) {
      candidate++;
    }

    return { nextNum: candidate, formatted: formatSequenceNumber(candidate) };
  }

  createRecord(registerId: string, values: Record<string, any>): RecordItem {
    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();

    const activeRegRecords = this.records.filter(
      (r) => r.registerId === registerId && !r.deletedAt
    );

    const existingNoUruts = new Set<string>();
    const existingSeqNums = new Set<number>();

    activeRegRecords.forEach((rec) => {
      const seq = rec.values?._sequence_number;
      const noUrutStr = rec.values?.no_urut ? String(rec.values.no_urut).trim() : '';

      if (typeof seq === 'number' && !isNaN(seq)) {
        existingSeqNums.add(seq);
      }
      if (noUrutStr) {
        existingNoUruts.add(noUrutStr);
        const parsed = parseInt(noUrutStr, 10);
        if (!isNaN(parsed)) existingSeqNums.add(parsed);
      }
    });

    const nextSeqInfo = this.getRegisterNextSequenceNumber(registerId);
    let assignedSeqNum = values._sequence_number
      ? Number(values._sequence_number)
      : nextSeqInfo.nextNum;
    let assignedNoUrut =
      values.no_urut && String(values.no_urut).trim() !== ''
        ? formatSequenceNumber(values.no_urut)
        : formatSequenceNumber(assignedSeqNum);

    // Anti-duplicate rule: bump to the next free number if taken.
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

    const finalValues = {
      ...values,
      _sequence_number: assignedSeqNum,
      no_urut: assignedNoUrut,
      _refRegisterCode: refRegisterCode,
      _refRecordId: refRecordId,
      _refKeyValue: refKeyValue,
    };

    const newRecord: RecordItem = {
      id: `rec_${registerId.toLowerCase()}_${Date.now()}_${Math.random()
        .toString(36)
        .substring(2, 6)}`,
      registerId,
      values: finalValues,
      createdBy: userName,
      createdAt: now,
      updatedBy: userName,
      updatedAt: now,
      refRegisterCode: refRegisterCode || undefined,
      refRecordId: refRecordId || undefined,
      refKeyValue: refKeyValue || undefined,
      _synced: true,
    };

    this.records.unshift(newRecord);
    notifyListeners();

    this.persistWrite(syncRecordToSupabase(newRecord), 'data register');

    const reg = this.getRegisterByCode(registerId);
    this.addAuditLog(
      'CREATE',
      reg?.code || registerId,
      newRecord.id,
      `Membuat data baru (No. Urut: ${finalValues.no_urut}) pada ${
        reg?.name || registerId
      }`
    );

    return newRecord;
  }

  updateRecord(recordId: string, values: Record<string, any>): RecordItem | undefined {
    const idx = this.records.findIndex((r) => r.id === recordId);
    if (idx === -1) return undefined;

    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();
    const oldRec = this.records[idx];

    // Nomor urut is locked: it must never change during an edit.
    const lockedNoUrut =
      oldRec.values.no_urut ||
      formatSequenceNumber(oldRec.values._sequence_number || 1);
    const lockedSeqNum =
      oldRec.values._sequence_number || parseInt(String(lockedNoUrut), 10) || 1;

    const refRegisterCode =
      values._refRegisterCode ??
      oldRec.refRegisterCode ??
      oldRec.values._refRegisterCode ??
      '';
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
      _synced: true,
    };

    this.records[idx] = updatedRecord;
    notifyListeners();

    this.persistWrite(syncRecordToSupabase(updatedRecord), 'perubahan data register');

    const reg = this.getRegisterByCode(oldRec.registerId);
    this.addAuditLog(
      'UPDATE',
      reg?.code || oldRec.registerId,
      recordId,
      `Mengubah data (No. Urut: ${lockedNoUrut}) pada ${
        reg?.name || oldRec.registerId
      }`
    );

    return updatedRecord;
  }

  deleteRecord(recordId: string): boolean {
    const targetRec = this.records.find((r) => String(r.id) === String(recordId));
    if (!targetRec) {
      console.warn('Record ID not found for deletion:', recordId);
      return false;
    }

    const user = this.getCurrentUser();
    if (!user || String(user.role).toUpperCase() !== 'ADMIN') {
      console.warn('Delete attempt rejected: User is not ADMIN');
      return false;
    }

    this.records = this.records.filter((r) => String(r.id) !== String(recordId));
    notifyListeners();

    this.persistWrite(deleteRecordFromSupabase(recordId), 'penghapusan data register');

    const reg =
      this.getRegisterByCode(targetRec.registerId) ||
      this.registers.find((r) => r.id === targetRec.registerId);
    this.addAuditLog(
      'DELETE',
      reg?.code || targetRec.registerId,
      recordId,
      `Admin ${user.name} menghapus data (No. Urut: ${
        targetRec.values?.no_urut || '-'
      }) pada ${reg?.name || targetRec.registerId}`
    );

    return true;
  }

  // -------------------------------------------------------------------------
  // Rekap configuration
  // -------------------------------------------------------------------------

  getRekapConfigs(): RekapColumnConfig[] {
    return this.rekapConfigs
      .filter((c) => c.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getAllRekapConfigs(): RekapColumnConfig[] {
    return [...this.rekapConfigs];
  }

  saveRekapConfigs(configs: RekapColumnConfig[]): void {
    const newIds = new Set(configs.map((c) => c.id));
    const removed = this.rekapConfigs.filter((c) => !newIds.has(c.id));

    this.rekapConfigs = configs;
    notifyListeners();

    this.persistWrite(syncRekapConfigsToSupabase(configs), 'konfigurasi rekap');
    removed.forEach((c) => {
      this.persistWrite(deleteRekapConfigFromSupabase(c.id), 'penghapusan kolom rekap');
    });

    this.addAuditLog(
      'REKAP_CONFIG',
      'REKAP',
      undefined,
      'Memperbarui konfigurasi kolom rekap dinamis'
    );
  }

  resetRekapConfigsToDefault(): RekapColumnConfig[] {
    this.saveRekapConfigs(INITIAL_REKAP_CONFIGS);
    return INITIAL_REKAP_CONFIGS;
  }

  // -------------------------------------------------------------------------
  // Rekap matrix (unchanged business rules, cache-backed)
  // -------------------------------------------------------------------------

  getDynamicRekapMatrix(): {
    columns: RekapColumnConfig[];
    rows: Array<Record<string, string>>;
    maxRows: number;
  } {
    const columns = this.getRekapConfigs();
    if (columns.length === 0) {
      return { columns: [], rows: [], maxRows: 0 };
    }

    const allRecords = this.records.filter((r) => !r.deletedAt);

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

    // 1. Edges from explicit refRecordId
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

    // 2. Edges from refRegisterCode + refKeyValue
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
        const targetRecs = registerRecordsMap[refRegCode] || [];
        targetRecs.forEach((tRec) => {
          const tId = String(tRec.id);
          if (tId === recId) return;

          const summary = this.getRecordKeySummary(tRec);
          const tKeyVal = summary.keyVal.toLowerCase().trim();
          const tNoUrut = String(tRec.values?.no_urut || '')
            .toLowerCase()
            .trim();
          const tSeqNum = String(tRec.values?._sequence_number || '').trim();

          const mainKeyField = this.getRegisterMainKeyField(tRec.registerId);
          const tMainVal = String(tRec.values?.[mainKeyField] || '')
            .toLowerCase()
            .trim();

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

    // 3. Edges from shared non-empty no_lp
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

    // 4. Connected components via BFS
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

        const neighbors = adj.get(currId);
        if (neighbors) {
          neighbors.forEach((nbrId) => {
            if (!visited.has(nbrId)) {
              visited.add(nbrId);
              queue.push(nbrId);
            }
          });
        }
      }

      components.push(comp);
    });

    // 5. Order components by register order, then sequence, then date
    const regOrderMap: Record<string, number> = {};
    allRegisters.forEach((reg) => {
      regOrderMap[reg.id] = reg.displayOrder;
      regOrderMap[reg.code] = reg.displayOrder;
    });

    const minComponentKey = (comp: RecordItem[]) => {
      let minRegOrder = 999;
      let minSeq = 999999;
      let minDate = '9999-99-99';

      comp.forEach((r) => {
        const rOrder = regOrderMap[r.registerId] || 99;
        const seq =
          r.values?._sequence_number ??
          parseInt(String(r.values?.no_urut || '0'), 10) ??
          999999;
        const date = r.createdAt || '';

        if (rOrder < minRegOrder) {
          minRegOrder = rOrder;
          minSeq = seq;
          minDate = date;
        } else if (rOrder === minRegOrder) {
          if (seq < minSeq) {
            minSeq = seq;
            minDate = date;
          }
        }
      });

      return { minRegOrder, minSeq, minDate };
    };

    components.sort((compA, compB) => {
      const a = minComponentKey(compA);
      const b = minComponentKey(compB);
      if (a.minRegOrder !== b.minRegOrder) return a.minRegOrder - b.minRegOrder;
      if (a.minSeq !== b.minSeq) return a.minSeq - b.minSeq;
      return a.minDate.localeCompare(b.minDate);
    });

    // 6. Output matrix rows
    const rows: Array<Record<string, string>> = [];
    components.forEach((comp, idx) => {
      const rowObj: Record<string, string> = { _rowIndex: String(idx + 1) };
      let hasData = false;

      columns.forEach((col) => {
        const matchingRecs = comp.filter(
          (r) => r.registerId === col.sourceRegisterId
        );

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
  // Global search
  // -------------------------------------------------------------------------

  searchGlobal(query: string): SearchResult[] {
    if (!query || query.trim().length === 0) return [];

    const q = query.toLowerCase().trim();
    const results: SearchResult[] = [];

    this.records.forEach((rec) => {
      if (rec.deletedAt) return;
      const reg = this.registers.find((r) => r.id === rec.registerId);
      if (!reg || !reg.isActive) return;

      const fields = this.fields.filter(
        (f) => f.registerId === rec.registerId && f.isActive
      );

      fields.forEach((field) => {
        const val = rec.values[field.fieldKey];
        if (val !== undefined && val !== null) {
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
        }
      });
    });

    return results;
  }

  // -------------------------------------------------------------------------
  // Audit logs
  // -------------------------------------------------------------------------

  getAuditLogs(): AuditLog[] {
    return [...this.auditLogs].sort(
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

    this.auditLogs.unshift(newLog);
    if (this.auditLogs.length > 500) this.auditLogs.length = 500;
    notifyListeners();

    this.persistWrite(syncAuditLogToSupabase(newLog), 'audit log');
  }

  // -------------------------------------------------------------------------
  // Maintenance / data transfer
  // -------------------------------------------------------------------------

  /** Re-fetch authoritative data from Supabase (no local database to reset). */
  resetToDefaultData(): void {
    void this.refresh();
  }

  /**
   * Kept for UI compatibility. Under the Supabase-first design the current
   * state already lives in Supabase, so this pushes any in-memory state back
   * up and reports success.
   */
  async saveCurrentDataAsInitialPreset(): Promise<{ success: boolean; message: string }> {
    if (!isSupabaseConfigured()) {
      return {
        success: false,
        message: 'Supabase belum dikonfigurasi. Tidak ada database tujuan.',
      };
    }

    try {
      // Registers first: fields has a foreign key to registers.
      const usersOk =
        this.users.length === 0 ? true : await syncUsersToSupabase(this.users);
      const registersOk =
        this.registers.length === 0
          ? true
          : await syncRegistersToSupabase(this.registers);
      const restOk = await Promise.all([
        this.fields.length === 0 ? true : syncFieldsToSupabase(this.fields),
        this.rekapConfigs.length === 0
          ? true
          : syncRekapConfigsToSupabase(this.rekapConfigs),
        this.records.length === 0 ? true : syncRecordsToSupabase(this.records),
      ]);

      if (!usersOk || !registersOk || restOk.some((result) => !result)) {
        return { success: false, message: 'Sebagian data gagal disimpan ke Supabase.' };
      }

      return {
        success: true,
        message: 'Seluruh data sudah tersimpan permanen di Supabase.',
      };
    } catch (err: any) {
      console.error('Error saving data to Supabase:', err);
      return {
        success: false,
        message: err?.message || 'Gagal menyimpan data ke Supabase.',
      };
    }
  }

  /**
   * Restore a full JSON backup by upserting it into Supabase and refreshing the
   * cache. Used by Import/Export -> Restore Full Backup.
   */
  async importFullBackup(data: {
    users?: User[];
    registers?: Register[];
    fields?: RegisterField[];
    records?: RecordItem[];
    rekapConfigs?: RekapColumnConfig[];
  }): Promise<boolean> {
    if (!isSupabaseConfigured()) return false;

    try {
      if (data.users) await syncUsersToSupabase(data.users);
      if (data.registers) await syncRegistersToSupabase(data.registers);
      if (data.fields) await syncFieldsToSupabase(data.fields);
      if (data.records) await syncRecordsToSupabase(data.records);
      if (data.rekapConfigs) await syncRekapConfigsToSupabase(data.rekapConfigs);

      const remote = await this.fetchRemoteData();
      this.applyRemoteData(remote);
      notifyListeners();
      return true;
    } catch (err) {
      console.error('Failed to import backup into Supabase:', err);
      return false;
    }
  }
}

export const store = new DataStore();

// Kick off the initial load from Supabase as soon as the module is imported.
void store.initialize();
