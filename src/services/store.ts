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
  syncRecordToSupabase,
  deleteRecordFromSupabase,
  syncAuditLogToSupabase,
  syncUserToSupabase,
  deleteUserFromSupabase,
  syncRegisterToSupabase,
  deleteRegisterFromSupabase,
  fetchRegistersFromSupabase,
  syncFieldsToSupabase,
  fetchFieldsFromSupabase,
  deleteFieldFromSupabase,
  fetchRecordsFromSupabase,
  fetchAuditLogsFromSupabase,
  fetchUsersFromSupabase,
  subscribeSupabaseRealtime,
} from '../lib/supabase';

const STORAGE_KEYS = {
  USERS: 'app_data_users_v4',
  CURRENT_USER: 'app_data_current_user_v4',
  IS_AUTH: 'app_data_is_auth_v4',
  REGISTERS: 'app_data_registers_v1',
  FIELDS: 'app_data_fields_v3',
  RECORDS: 'app_data_records_v3',
  REKAP_CONFIGS: 'app_data_rekap_configs_v1',
  AUDIT_LOGS: 'app_data_audit_logs_v1',
  SEQUENCES: 'app_data_sequences_v1',
  DELETED_IDS: 'app_data_deleted_record_ids_v1',
  DELETED_REGISTERS: 'app_data_deleted_register_ids_v1',
  DELETED_FIELDS: 'app_data_deleted_field_ids_v1',
};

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

// Helper to safely read localStorage
function getItem<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const data = localStorage.getItem(key);
    return data ? JSON.parse(data) : fallback;
  } catch (e) {
    return fallback;
  }
}

// Helper to safely write localStorage
function setItem<T>(key: string, value: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
    notifyListeners();
  } catch (e) {
    console.error(`Failed to write key ${key} to localStorage:`, e);
  }
}

// ---------------------------------------------------------------------------
// Deletion tombstones
//
// Hapus data harus "lengket". Tanpa tombstone, sebuah baris yang dihapus akan
// hidup lagi dari dua sumber:
//   1. INITIAL_RECORDS di-seed ulang oleh getAllRecords() begitu id-nya hilang
//      dari localStorage.
//   2. pollSupabaseData() (jalan tiap 3 detik) menganggap baris yang masih ada
//      di Supabase sebagai "record baru dari device lain" lalu menaruhnya lagi.
// Tombstone mencatat id yang sudah dihapus sehingga kedua sumber di atas
// mengabaikannya, dan penghapusan remote diulang sampai benar-benar hilang.
// ---------------------------------------------------------------------------
type Tombstones = Record<string, string>;

function readTombstones(key: string): Tombstones {
  const raw = getItem<Tombstones>(key, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function isMarked(key: string, id: string): boolean {
  return Object.prototype.hasOwnProperty.call(readTombstones(key), String(id));
}

function addMark(key: string, id: string): void {
  const marks = readTombstones(key);
  marks[String(id)] = new Date().toISOString();
  setItem(key, marks);
}

function clearMark(key: string, id: string): void {
  const marks = readTombstones(key);
  if (Object.prototype.hasOwnProperty.call(marks, String(id))) {
    delete marks[String(id)];
    setItem(key, marks);
  }
}

function isTombstoned(id: string): boolean {
  return isMarked(STORAGE_KEYS.DELETED_IDS, id);
}

function addTombstone(id: string): void {
  addMark(STORAGE_KEYS.DELETED_IDS, id);
}

function clearTombstone(id: string): void {
  clearMark(STORAGE_KEYS.DELETED_IDS, id);
}

function isRegisterDeleted(id: string): boolean {
  return isMarked(STORAGE_KEYS.DELETED_REGISTERS, id);
}

function addRegisterTombstone(id: string): void {
  addMark(STORAGE_KEYS.DELETED_REGISTERS, id);
}

function isFieldDeleted(id: string): boolean {
  return isMarked(STORAGE_KEYS.DELETED_FIELDS, id);
}

function addFieldTombstone(id: string): void {
  addMark(STORAGE_KEYS.DELETED_FIELDS, id);
}

// Store Class / Controller
class DataStore {
  // Users & Auth
  getUsers(): User[] {
    const stored = getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
    const storedList = Array.isArray(stored) ? stored : [];
    const storedEmails = new Set(storedList.map((u) => u.email.toLowerCase().trim()));

    let hasNew = false;
    const merged = [...storedList];

    INITIAL_USERS.forEach((initU) => {
      if (!storedEmails.has(initU.email.toLowerCase().trim())) {
        merged.push(initU);
        hasNew = true;
        syncUserToSupabase(initU);
      }
    });

    if (hasNew || storedList.length === 0) {
      setItem(STORAGE_KEYS.USERS, merged);
    }

    return merged;
  }

  isAuthenticated(): boolean {
    return getItem<boolean>(STORAGE_KEYS.IS_AUTH, false);
  }

  getCurrentUser(): User | null {
    const isAuth = this.isAuthenticated();
    if (!isAuth) return null;
    const users = this.getUsers();
    const current = getItem<User | null>(STORAGE_KEYS.CURRENT_USER, null);
    return current || users[0] || INITIAL_USERS[0];
  }

  setCurrentUser(user: User): void {
    setItem(STORAGE_KEYS.CURRENT_USER, user);
  }

  login(email: string, password?: string): { success: boolean; message: string; user?: User } {
    const users = this.getUsers();
    const targetUser = users.find(
      (u) => u.email.toLowerCase().trim() === email.toLowerCase().trim()
    );

    if (!targetUser) {
      return { success: false, message: 'Username tidak terdaftar dalam sistem!' };
    }

    if (password && targetUser.password && password !== targetUser.password) {
      return { success: false, message: 'Kata sandi / Password salah!' };
    }

    setItem(STORAGE_KEYS.CURRENT_USER, targetUser);
    setItem(STORAGE_KEYS.IS_AUTH, true);
    this.addAuditLog(
      'CREATE',
      'AUTH',
      targetUser.id,
      `User ${targetUser.name} (${targetUser.role}) berhasil masuk ke dalam sistem.`
    );

    return { success: true, message: 'Berhasil login!', user: targetUser };
  }

  updateUser(userId: string, updatedFields: Partial<User>): boolean {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === userId);
    if (idx === -1) return false;

    users[idx] = { ...users[idx], ...updatedFields };
    setItem(STORAGE_KEYS.USERS, users);

    // If active current user updated, refresh session
    const current = getItem<User | null>(STORAGE_KEYS.CURRENT_USER, null);
    if (current && current.id === userId) {
      setItem(STORAGE_KEYS.CURRENT_USER, users[idx]);
    }

    // Sync to Supabase
    syncUserToSupabase(users[idx]);

    this.addAuditLog(
      'UPDATE',
      'USER_SETTING',
      userId,
      `Admin mengubah data/password akun user: ${users[idx].name} (${users[idx].email})`
    );

    return true;
  }

  addUser(newUser: Partial<User>): User {
    const users = this.getUsers();
    const created: User = {
      id: `usr_${Date.now()}`,
      name: newUser.name || 'User Baru',
      email: newUser.email || `user_${Date.now()}`,
      role: newUser.role || 'USER',
      nrp: newUser.nrp || '8500000',
      department: newUser.department || 'Petugas Operator Reskrim',
      password: newUser.password || 'user123',
    };

    users.push(created);
    setItem(STORAGE_KEYS.USERS, users);

    // Sync to Supabase
    syncUserToSupabase(created);

    this.addAuditLog(
      'CREATE',
      'USER_SETTING',
      created.id,
      `Admin membuat akun user baru: ${created.name} (${created.email})`
    );

    return created;
  }

  deleteUser(userId: string): boolean {
    const users = this.getUsers();
    const target = users.find((u) => u.id === userId);
    if (!target) return false;

    const filtered = users.filter((u) => u.id !== userId);
    setItem(STORAGE_KEYS.USERS, filtered);

    // Sync to Supabase
    deleteUserFromSupabase(userId);

    this.addAuditLog(
      'DELETE',
      'USER_SETTING',
      userId,
      `Admin menghapus akun user: ${target.name} (${target.email})`
    );

    return true;
  }

  loginAsUser(user: User): void {
    setItem(STORAGE_KEYS.CURRENT_USER, user);
    setItem(STORAGE_KEYS.IS_AUTH, true);
    this.addAuditLog(
      'CREATE',
      'AUTH',
      user.id,
      `User ${user.name} (${user.role}) berhasil masuk melalui Quick Login Demo.`
    );
  }

  logout(): void {
    const currentUser = getItem<User | null>(STORAGE_KEYS.CURRENT_USER, null);
    if (currentUser) {
      this.addAuditLog(
        'DELETE',
        'AUTH',
        currentUser.id,
        `User ${currentUser.name} keluar dari sistem.`
      );
    }
    setItem(STORAGE_KEYS.IS_AUTH, false);
    setItem(STORAGE_KEYS.CURRENT_USER, null);
  }

  // Registers
  getRegisters(): Register[] {
    const regs = getItem<Register[]>(STORAGE_KEYS.REGISTERS, INITIAL_REGISTERS);
    const existingIds = new Set(regs.map((r) => r.id || r.code));
    let hasNew = false;
    const merged = regs.filter((r) => !isRegisterDeleted(r.id || r.code));

    INITIAL_REGISTERS.forEach((initR) => {
      // Register yang pernah dihapus admin tidak boleh distub ulang.
      if (isRegisterDeleted(initR.id) || isRegisterDeleted(initR.code)) return;
      if (!existingIds.has(initR.id) && !existingIds.has(initR.code)) {
        merged.push(initR);
        hasNew = true;
      }
    });

    if (hasNew || merged.length !== regs.length) {
      setItem(STORAGE_KEYS.REGISTERS, merged);
    }

    return merged.sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getRegisterByCode(code: string): Register | undefined {
    return this.getRegisters().find((r) => r.code === code || r.id === code);
  }

  updateRegister(codeOrId: string, updatedData: Partial<Register>): boolean {
    const regs = this.getRegisters();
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
    setItem(STORAGE_KEYS.REGISTERS, regs);

    // Sync register change to Supabase
    syncRegisterToSupabase(updatedReg);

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
    const regs = this.getRegisters();

    let code = newRegData.code?.trim().toUpperCase();
    if (!code) {
      const rCodes = regs
        .map((r) => r.code)
        .filter((c) => /^R\d+$/i.test(c))
        .map((c) => parseInt(c.replace(/^R/i, ''), 10))
        .filter((num) => !isNaN(num));

      const maxR = rCodes.length > 0 ? Math.max(...rCodes) : 37;
      code = `R${maxR + 1}`;
    }

    if (regs.some((r) => r.code === code || r.id === code)) {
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
      displayOrder: regs.length + 1,
      isActive: true,
    };

    regs.push(newReg);
    setItem(STORAGE_KEYS.REGISTERS, regs);

    // Kode ini mungkin pernah dihapus lalu dibuat ulang: cabut tombstone-nya.
    clearMark(STORAGE_KEYS.DELETED_REGISTERS, code);

    // Default initial fields for this new register
    const newFields: RegisterField[] = [
      { id: `f_${code}_1`, registerId: code, fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_2`, registerId: code, fieldKey: 'no_surat', fieldLabel: 'NO. SURAT / BERKAS / LP', fieldType: 'text', displayOrder: 2, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_3`, registerId: code, fieldKey: 'tanggal', fieldLabel: 'TANGGAL', fieldType: 'date', displayOrder: 3, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_4`, registerId: code, fieldKey: 'nama_subjek', fieldLabel: 'NAMA SUBJEK / TSK / PEMOHON', fieldType: 'text', displayOrder: 4, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${code}_5`, registerId: code, fieldKey: 'keterangan', fieldLabel: 'KETERANGAN', fieldType: 'textarea', displayOrder: 5, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
    ];

    const allFields = this.getAllFields();
    const updatedFields = [...allFields, ...newFields];
    setItem(STORAGE_KEYS.FIELDS, updatedFields);

    // Sync register & new fields to Supabase
    syncRegisterToSupabase(newReg);
    syncFieldsToSupabase(newFields);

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
    const regs = this.getRegisters();
    const idx = regs.findIndex((r) => r.code === codeOrId || r.id === codeOrId);
    if (idx === -1) return false;

    const reg = regs[idx];
    const regKey = reg.id || reg.code;

    regs.splice(idx, 1);
    setItem(STORAGE_KEYS.REGISTERS, regs);

    // Tombstone: cegah seed ulang dari INITIAL_REGISTERS dan cegah poll
    // memasukkan register ini lagi dari Supabase.
    addRegisterTombstone(regKey);
    if (reg.code && reg.code !== regKey) addRegisterTombstone(reg.code);

    // Kolom milik register ini ikut dihapus (lokal) supaya tidak yatim.
    const allFields = getItem<RegisterField[]>(STORAGE_KEYS.FIELDS, INITIAL_FIELDS);
    const keptFields = allFields.filter((f) => f.registerId !== regKey);
    if (keptFields.length !== allFields.length) {
      setItem(STORAGE_KEYS.FIELDS, keptFields);
    }

    // Hapus di Supabase: tabel registers, tabel fields, dan cermin sys_reg_.
    void deleteRegisterFromSupabase(regKey).then((ok) => {
      if (!ok) console.warn('Hapus register remote belum berhasil, akan dicoba ulang:', regKey);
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

  // Fields
  getFieldsByRegisterId(registerId: string): RegisterField[] {
    const allFields = this.getAllFields();
    const found = allFields
      .filter((f) => f.registerId === registerId && f.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);

    if (found.length > 0) return found;

    // Check if initial fields has default fields for this register
    const initFound = INITIAL_FIELDS.filter((f) => f.registerId === registerId && f.isActive);
    if (initFound.length > 0) return initFound;

    // Default generic fields for any of the 37 registers if specific ones are not defined
    return [
      { id: `f_${registerId}_1`, registerId, fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${registerId}_2`, registerId, fieldKey: 'no_surat', fieldLabel: 'NO. SURAT / BERKAS / LP', fieldType: 'text', displayOrder: 2, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${registerId}_3`, registerId, fieldKey: 'tanggal', fieldLabel: 'TANGGAL', fieldType: 'date', displayOrder: 3, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${registerId}_4`, registerId, fieldKey: 'nama_subjek', fieldLabel: 'NAMA SUBJEK / TSK / PEMOHON', fieldType: 'text', displayOrder: 4, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${registerId}_5`, registerId, fieldKey: 'uraian', fieldLabel: 'URAIAN / KASUS / PERKARA', fieldType: 'text', displayOrder: 5, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
      { id: `f_${registerId}_6`, registerId, fieldKey: 'keterangan', fieldLabel: 'KETERANGAN', fieldType: 'textarea', displayOrder: 6, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
    ];
  }

  getAllFields(): RegisterField[] {
    const stored = getItem<RegisterField[]>(STORAGE_KEYS.FIELDS, INITIAL_FIELDS);
    const storedIds = new Set(stored.map((f) => f.id));
    let hasNew = false;
    const merged = stored.filter((f) => !isFieldDeleted(f.id));

    INITIAL_FIELDS.forEach((initF) => {
      if (isFieldDeleted(initF.id)) return;
      if (!storedIds.has(initF.id)) {
        merged.push(initF);
        hasNew = true;
      }
    });

    if (hasNew || merged.length !== stored.length) {
      setItem(STORAGE_KEYS.FIELDS, merged);
    }

    return merged;
  }

  saveFieldsForRegister(registerId: string, fields: RegisterField[]): void {
    const allFields = this.getAllFields();
    
    // Find old fields for this register to detect deletions
    const oldRegFields = allFields.filter((f) => f.registerId === registerId);

    // Keep fields of other registers
    const otherFields = allFields.filter((f) => f.registerId !== registerId);

    // Normalize display orders sequentially 1..N & clean groupHeader
    const normalized = fields.map((f, idx) => ({
      ...f,
      registerId,
      displayOrder: idx + 1,
      groupHeader: f.groupHeader ? f.groupHeader.trim() : undefined,
    }));

    // Detect deleted fields and remove them from Supabase
    const newIds = new Set(normalized.map((f) => f.id));
    for (const oldF of oldRegFields) {
      if (!newIds.has(oldF.id)) {
        addFieldTombstone(oldF.id);
        deleteFieldFromSupabase(oldF.id);
      }
    }

    const updated = [...otherFields, ...normalized];
    setItem(STORAGE_KEYS.FIELDS, updated);

    // Kolom yang disimpan/dibuat ulang tidak lagi dianggap terhapus.
    normalized.forEach((f) => clearMark(STORAGE_KEYS.DELETED_FIELDS, f.id));

    // Sync updated columns/fields to Supabase
    syncFieldsToSupabase(normalized);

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
    let targetFields: RegisterField[] = [];

    if (defaultFields.length > 0) {
      targetFields = defaultFields;
    } else {
      targetFields = [
        { id: `f_${registerId}_1`, registerId, fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
        { id: `f_${registerId}_2`, registerId, fieldKey: 'no_surat', fieldLabel: 'NO. SURAT / BERKAS / LP', fieldType: 'text', displayOrder: 2, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
        { id: `f_${registerId}_3`, registerId, fieldKey: 'tanggal', fieldLabel: 'TANGGAL', fieldType: 'date', displayOrder: 3, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
        { id: `f_${registerId}_4`, registerId, fieldKey: 'nama_subjek', fieldLabel: 'NAMA SUBJEK / TSK / PEMOHON', fieldType: 'text', displayOrder: 4, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
        { id: `f_${registerId}_5`, registerId, fieldKey: 'uraian', fieldLabel: 'URAIAN / KASUS / PERKARA', fieldType: 'text', displayOrder: 5, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
        { id: `f_${registerId}_6`, registerId, fieldKey: 'keterangan', fieldLabel: 'KETERANGAN', fieldType: 'textarea', displayOrder: 6, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
      ];
    }

    this.saveFieldsForRegister(registerId, targetFields);
    return targetFields;
  }

  addField(field: Omit<RegisterField, 'id'>): RegisterField {
    const allFields = this.getAllFields();
    const newField: RegisterField = {
      ...field,
      id: `f_${field.registerId}_${Date.now()}`,
    };
    allFields.push(newField);
    setItem(STORAGE_KEYS.FIELDS, allFields);

    // Sync new field to Supabase
    syncFieldsToSupabase([newField]);

    notifyListeners();
    return newField;
  }

  updateField(updatedField: RegisterField): void {
    const allFields = this.getAllFields();
    const idx = allFields.findIndex((f) => f.id === updatedField.id);
    if (idx !== -1) {
      allFields[idx] = updatedField;
      setItem(STORAGE_KEYS.FIELDS, allFields);

      // Sync updated field to Supabase
      syncFieldsToSupabase([updatedField]);

      notifyListeners();
    }
  }

  deleteField(fieldId: string): void {
    const allFields = this.getAllFields();
    let targetField: RegisterField | undefined;
    const updated = allFields.map((f) => {
      if (f.id === fieldId) {
        targetField = { ...f, isActive: false };
        return targetField;
      }
      return f;
    });
    setItem(STORAGE_KEYS.FIELDS, updated);

    // Tombstone: kolom ini tidak boleh distub ulang dari INITIAL_FIELDS.
    addFieldTombstone(fieldId);

    if (targetField) {
      syncFieldsToSupabase([targetField]);
    }
    deleteFieldFromSupabase(fieldId);

    notifyListeners();
  }

  // Helper to find the main key field name for a register (e.g. 'no_lp', 'no_tahanan', etc.)
  getRegisterMainKeyField(registerCodeOrId: string): string {
    const reg = this.getRegisterByCode(registerCodeOrId);
    if (!reg) return 'no_lp';
    const fields = this.getFieldsByRegisterId(reg.id);
    
    // Explicit mappings for common registers
    if (reg.code === 'B1') return 'no_lp';
    if (reg.code === 'B2') return 'no_tahanan';
    if (reg.code === 'B3') return 'no_spdp';
    if (reg.code === 'B4') return 'no_surat';
    if (reg.code === 'B5') return 'no_penangkapan';

    // Fallback: look for field starting with 'no_' that is not 'no_urut'
    const keyField = fields.find(
      (f) => f.fieldKey.startsWith('no_') && f.fieldKey !== 'no_urut'
    );
    if (keyField) return keyField.fieldKey;

    // Fallback 2: first field that is not no_urut
    const nonSeq = fields.find((f) => f.fieldKey !== 'no_urut');
    return nonSeq ? nonSeq.fieldKey : 'no_urut';
  }

  // Helper to extract formatted summary label & key value for parent reference dropdowns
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

  // Records
  getAllRecords(): RecordItem[] {
    const stored = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);
    const storedIds = new Set(stored.map((r) => r.id));
    let hasNew = false;
    const merged = [...stored];

    INITIAL_RECORDS.forEach((initR) => {
      // Jangan seed ulang baris yang sudah pernah dihapus.
      if (!storedIds.has(initR.id) && !isTombstoned(initR.id)) {
        merged.push(initR);
        hasNew = true;
      }
    });

    if (hasNew) {
      setItem(STORAGE_KEYS.RECORDS, merged);
    }

    return merged;
  }

  getRecords(registerId: string): RecordItem[] {
    const allRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);
    return allRecords
      .filter((r) => r.registerId === registerId && !r.deletedAt)
      .sort((a, b) => {
        const seqA = a.values?._sequence_number ?? parseInt(String(a.values?.no_urut || '0'), 10) ?? 0;
        const seqB = b.values?._sequence_number ?? parseInt(String(b.values?.no_urut || '0'), 10) ?? 0;
        if (seqA !== seqB) {
          return seqA - seqB; // Smallest number first (001, 002, 003...)
        }
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
  }

  // Sequence Counter Management
  getRegisterNextSequenceNumber(registerId: string): { nextNum: number; formatted: string } {
    const allRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);
    // Scan only active non-deleted records for this register
    const activeRegRecords = allRecords.filter((r) => r.registerId === registerId && !r.deletedAt);

    const usedSeqNums = new Set<number>();
    let minVal = Infinity;
    let maxVal = 0;

    activeRegRecords.forEach((rec) => {
      const rawSeq = rec.values?._sequence_number;
      let parsed = typeof rawSeq === 'number' && !isNaN(rawSeq) ? rawSeq : 0;

      if (!parsed && rec.values?.no_urut) {
        parsed = parseInt(String(rec.values.no_urut).trim(), 10);
      }

      if (parsed && !isNaN(parsed) && parsed > 0) {
        usedSeqNums.add(parsed);
        if (parsed > maxVal) maxVal = parsed;
        if (parsed < minVal) minVal = parsed;
      }
    });

    if (usedSeqNums.size === 0) {
      return {
        nextNum: 1,
        formatted: formatSequenceNumber(1),
      };
    }

    // Find the first available unused gap number starting from 1 (or minVal if minVal > 10)
    const startNum = minVal > 10 ? minVal : 1;
    let candidate = startNum;

    while (usedSeqNums.has(candidate)) {
      candidate++;
    }

    return {
      nextNum: candidate,
      formatted: formatSequenceNumber(candidate),
    };
  }

  getRecordById(recordId: string): RecordItem | undefined {
    const allRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);
    return allRecords.find((r) => r.id === recordId && !r.deletedAt);
  }

  createRecord(registerId: string, values: Record<string, any>): RecordItem {
    const allRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);
    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();

    // Scan all existing active records for this register
    const activeRegRecords = allRecords.filter((r) => r.registerId === registerId && !r.deletedAt);
    
    let maxVal = 0;
    const existingNoUruts = new Set<string>();
    const existingSeqNums = new Set<number>();

    activeRegRecords.forEach((rec) => {
      const seq = rec.values?._sequence_number;
      const noUrutStr = rec.values?.no_urut ? String(rec.values.no_urut).trim() : '';
      
      if (typeof seq === 'number' && !isNaN(seq)) {
        existingSeqNums.add(seq);
        if (seq > maxVal) maxVal = seq;
      }
      if (noUrutStr) {
        existingNoUruts.add(noUrutStr);
        const parsed = parseInt(noUrutStr, 10);
        if (!isNaN(parsed)) {
          existingSeqNums.add(parsed);
          if (parsed > maxVal) maxVal = parsed;
        }
      }
    });

    const nextSeqInfo = this.getRegisterNextSequenceNumber(registerId);
    let defaultNextNum = nextSeqInfo.nextNum;

    let assignedSeqNum = values._sequence_number ? Number(values._sequence_number) : defaultNextNum;
    let assignedNoUrut = values.no_urut && String(values.no_urut).trim() !== ''
      ? formatSequenceNumber(values.no_urut)
      : formatSequenceNumber(assignedSeqNum);

    // ANTI-DUPLICATE RULE: If assigned sequence number or no_urut ALREADY EXISTS in another active record, auto-increment to next available unused gap!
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

    const finalValues = {
      ...values,
      _sequence_number: assignedSeqNum,
      no_urut: assignedNoUrut,
      _refRegisterCode: refRegisterCode,
      _refRecordId: refRecordId,
      _refKeyValue: refKeyValue,
    };

    // Store updated sequence counter
    const sequences = getItem<Record<string, number>>(STORAGE_KEYS.SEQUENCES, {});
    sequences[registerId] = Math.max(sequences[registerId] || 0, assignedSeqNum);
    setItem(STORAGE_KEYS.SEQUENCES, sequences);

    const newRecord: RecordItem = {
      id: `rec_${registerId.toLowerCase()}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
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

    allRecords.unshift(newRecord);
    setItem(STORAGE_KEYS.RECORDS, allRecords);

    // Sync to Supabase automatically
    syncRecordToSupabase(newRecord);

    // Audit log
    const reg = this.getRegisterByCode(registerId);
    this.addAuditLog(
      'CREATE',
      reg?.code || registerId,
      newRecord.id,
      `Membuat data baru (No. Urut: ${finalValues.no_urut}) pada ${reg?.name || registerId}`
    );

    notifyListeners();
    return newRecord;
  }

  updateRecord(recordId: string, values: Record<string, any>): RecordItem | undefined {
    const allRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);
    const idx = allRecords.findIndex((r) => r.id === recordId);
    if (idx === -1) return undefined;

    const user = this.getCurrentUser();
    const userName = user ? user.name : 'Sistem Operator';
    const now = new Date().toISOString();
    const oldRec = allRecords[idx];

    // RULE 5: NOMOR TIDAK BOLEH BERUBAH SAAT EDIT!
    // Lock no_urut and _sequence_number to their initial creation values
    const lockedNoUrut = oldRec.values.no_urut || formatSequenceNumber(oldRec.values._sequence_number || 1);
    const lockedSeqNum = oldRec.values._sequence_number || parseInt(String(lockedNoUrut), 10) || 1;

    const refRegisterCode = values._refRegisterCode ?? oldRec.refRegisterCode ?? oldRec.values._refRegisterCode ?? '';
    const refRecordId = values._refRecordId ?? oldRec.refRecordId ?? oldRec.values._refRecordId ?? '';
    const refKeyValue = values._refKeyValue ?? oldRec.refKeyValue ?? oldRec.values._refKeyValue ?? '';

    const updatedRecord: RecordItem = {
      ...oldRec,
      values: {
        ...oldRec.values,
        ...values,
        no_urut: lockedNoUrut, // Locked permanently
        _sequence_number: lockedSeqNum, // Locked permanently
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

    allRecords[idx] = updatedRecord;
    setItem(STORAGE_KEYS.RECORDS, allRecords);

    // Sync to Supabase automatically
    syncRecordToSupabase(updatedRecord);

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
    const allRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);
    const targetRec = allRecords.find((r) => String(r.id) === String(recordId));
    if (!targetRec) {
      console.warn('Record ID not found for deletion:', recordId);
      return false;
    }

    const user = this.getCurrentUser();
    if (!user || String(user.role).toUpperCase() !== 'ADMIN') {
      console.warn('Delete attempt rejected: User is not ADMIN');
      return false;
    }

    // 1. Remove from local active records array (Hard Delete locally)
    const activeRecords = allRecords.filter((r) => String(r.id) !== String(recordId));
    setItem(STORAGE_KEYS.RECORDS, activeRecords);

    // 2. Tandai sebagai tombstone supaya baris ini tidak di-seed ulang dari
    //    INITIAL_RECORDS maupun ditarik balik oleh pollSupabaseData().
    addTombstone(recordId);

    // 3. Execute Hard Delete in Supabase SQL Database. Ditunggu (await) agar
    //    polling 3 detik berikutnya tidak sempat membaca baris yang belum
    //    terhapus lalu mengembalikannya ke layar.
    void deleteRecordFromSupabase(recordId).then((ok) => {
      if (!ok) {
        console.warn('Remote delete pending, akan dicoba ulang oleh sinkronisasi:', recordId);
      }
    });

    // 4. Record Audit Log
    const reg = this.getRegisterByCode(targetRec.registerId) || this.getRegisters().find((r) => r.id === targetRec.registerId);
    this.addAuditLog(
      'DELETE',
      reg?.code || targetRec.registerId,
      recordId,
      `Admin ${user.name} menghapus data (No. Urut: ${targetRec.values?.no_urut || '-'}) pada ${reg?.name || targetRec.registerId}`
    );

    notifyListeners();
    return true;
  }

  // Rekap Configuration
  getRekapConfigs(): RekapColumnConfig[] {
    const configs = getItem<RekapColumnConfig[]>(STORAGE_KEYS.REKAP_CONFIGS, INITIAL_REKAP_CONFIGS);
    return configs
      .filter((c) => c.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getAllRekapConfigs(): RekapColumnConfig[] {
    const stored = getItem<RekapColumnConfig[]>(STORAGE_KEYS.REKAP_CONFIGS, INITIAL_REKAP_CONFIGS);
    const storedIds = new Set(stored.map((c) => c.id));
    let hasNew = false;
    const merged = [...stored];

    INITIAL_REKAP_CONFIGS.forEach((initC) => {
      if (!storedIds.has(initC.id)) {
        merged.push(initC);
        hasNew = true;
      }
    });

    if (hasNew) {
      setItem(STORAGE_KEYS.REKAP_CONFIGS, merged);
    }

    return merged;
  }

  saveRekapConfigs(configs: RekapColumnConfig[]): void {
    setItem(STORAGE_KEYS.REKAP_CONFIGS, configs);
    this.addAuditLog('REKAP_CONFIG', 'REKAP', undefined, 'Memperbarui konfigurasi kolom rekap dinamis');
  }

  resetRekapConfigsToDefault(): RekapColumnConfig[] {
    setItem(STORAGE_KEYS.REKAP_CONFIGS, INITIAL_REKAP_CONFIGS);
    this.addAuditLog('REKAP_CONFIG', 'REKAP', undefined, 'Mengembalikan konfigurasi rekapitulasi ke default official');
    return INITIAL_REKAP_CONFIGS;
  }

  // Generate dynamic rekap data table matrix aligned by continuous case linkages (direct reference)
  getDynamicRekapMatrix(): {
    columns: RekapColumnConfig[];
    rows: Array<Record<string, string>>;
    maxRows: number;
  } {
    const columns = this.getRekapConfigs();
    if (columns.length === 0) {
      return { columns: [], rows: [], maxRows: 0 };
    }

    const allRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS)
      .filter((r) => !r.deletedAt);

    // Map record.id -> record object
    const recordMap = new Map<string, RecordItem>();
    allRecords.forEach((r) => recordMap.set(String(r.id), r));

    // Map register code/id -> active records
    const registerRecordsMap: Record<string, RecordItem[]> = {};
    const allRegisters = this.getRegisters();
    allRegisters.forEach((reg) => {
      const recs = this.getRecords(reg.id);
      registerRecordsMap[reg.id] = recs;
      registerRecordsMap[reg.code] = recs;
    });

    // Build graph adjacency list
    const adj = new Map<string, Set<string>>();
    allRecords.forEach((r) => adj.set(String(r.id), new Set()));

    // 1. Edges from explicit refRecordId
    allRecords.forEach((rec) => {
      const recId = String(rec.id);
      const refRecId = rec.refRecordId || rec.values?._refRecordId ? String(rec.refRecordId || rec.values?._refRecordId).trim() : '';
      if (refRecId && recordMap.has(refRecId) && refRecId !== recId) {
        adj.get(recId)?.add(refRecId);
        adj.get(refRecId)?.add(recId);
      }
    });

    // 2. Edges from refRegisterCode + refKeyValue (for records without explicit matching refRecordId or imported data)
    allRecords.forEach((rec) => {
      const recId = String(rec.id);
      const refRegCode = rec.refRegisterCode || rec.values?._refRegisterCode ? String(rec.refRegisterCode || rec.values?._refRegisterCode).trim() : '';
      const refKeyVal = rec.refKeyValue || rec.values?._refKeyValue ? String(rec.refKeyValue || rec.values?._refKeyValue).toLowerCase().trim() : '';

      if (refRegCode && refKeyVal && refKeyVal !== '-') {
        const targetRecs = registerRecordsMap[refRegCode] || [];
        targetRecs.forEach((tRec) => {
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

    // 3. Edges from shared non-empty no_lp (Police Report Number)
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

    // 4. Find Connected Components via BFS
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

    // 5. Order components
    const regOrderMap: Record<string, number> = {};
    allRegisters.forEach((reg) => {
      regOrderMap[reg.id] = reg.displayOrder;
      regOrderMap[reg.code] = reg.displayOrder;
    });

    components.sort((compA, compB) => {
      let minRegOrderA = 999;
      let minSeqA = 999999;
      let minDateA = '9999-99-99';

      compA.forEach((r) => {
        const rOrder = regOrderMap[r.registerId] || 99;
        const seq = r.values?._sequence_number ?? parseInt(String(r.values?.no_urut || '0'), 10) ?? 999999;
        const date = r.createdAt || '';

        if (rOrder < minRegOrderA) {
          minRegOrderA = rOrder;
          minSeqA = seq;
          minDateA = date;
        } else if (rOrder === minRegOrderA) {
          if (seq < minSeqA) {
            minSeqA = seq;
            minDateA = date;
          }
        }
      });

      let minRegOrderB = 999;
      let minSeqB = 999999;
      let minDateB = '9999-99-99';

      compB.forEach((r) => {
        const rOrder = regOrderMap[r.registerId] || 99;
        const seq = r.values?._sequence_number ?? parseInt(String(r.values?.no_urut || '0'), 10) ?? 999999;
        const date = r.createdAt || '';

        if (rOrder < minRegOrderB) {
          minRegOrderB = rOrder;
          minSeqB = seq;
          minDateB = date;
        } else if (rOrder === minRegOrderB) {
          if (seq < minSeqB) {
            minSeqB = seq;
            minDateB = date;
          }
        }
      });

      if (minRegOrderA !== minRegOrderB) return minRegOrderA - minRegOrderB;
      if (minSeqA !== minSeqB) return minSeqA - minSeqB;
      return minDateA.localeCompare(minDateB);
    });

    // 6. Output matrix rows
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

      if (hasData) {
        rows.push(rowObj);
      }
    });

    return { columns, rows, maxRows: rows.length };
  }

  // Global Search / Resume across all 37 registers!
  searchGlobal(query: string): SearchResult[] {
    if (!query || query.trim().length === 0) return [];

    const q = query.toLowerCase().trim();
    const registers = this.getRegisters();
    const allFields = this.getAllFields();
    const allRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);

    const results: SearchResult[] = [];

    allRecords.forEach((rec) => {
      if (rec.deletedAt) return;
      const reg = registers.find((r) => r.id === rec.registerId);
      if (!reg || !reg.isActive) return;

      const fields = allFields.filter((f) => f.registerId === rec.registerId && f.isActive);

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

  // Audit Logs
  getAuditLogs(): AuditLog[] {
    const logs = getItem<AuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []);
    return logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  addAuditLog(
    action: AuditLog['action'],
    registerCode: string,
    recordId: string | undefined,
    details: string
  ): void {
    const logs = getItem<AuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []);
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
    // Keep last 500 logs
    if (logs.length > 500) logs.length = 500;
    setItem(STORAGE_KEYS.AUDIT_LOGS, logs);

    // Sync Audit Log event across all accounts to Supabase automatically
    syncAuditLogToSupabase(newLog);
  }

  // Data Reset to Default (useful for POC reset)
  resetToDefaultData(): void {
    localStorage.removeItem(STORAGE_KEYS.REGISTERS);
    localStorage.removeItem(STORAGE_KEYS.FIELDS);
    localStorage.removeItem(STORAGE_KEYS.RECORDS);
    localStorage.removeItem(STORAGE_KEYS.REKAP_CONFIGS);
    localStorage.removeItem(STORAGE_KEYS.AUDIT_LOGS);
    localStorage.removeItem(STORAGE_KEYS.USERS);
    localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    localStorage.removeItem(STORAGE_KEYS.IS_AUTH);
    notifyListeners();
  }

  // Save current Local Storage state directly into src/data/initialData.ts so Publish builds inherit it
  async saveCurrentDataAsInitialPreset(): Promise<{ success: boolean; message: string }> {
    try {
      const payload = {
        users: this.getUsers(),
        registers: this.getRegisters(),
        fields: this.getAllFields(),
        records: this.getAllRecords(),
        rekapConfigs: this.getRekapConfigs(),
      };

      const res = await fetch('/api/save-initial-data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const json = await res.json();
        return {
          success: true,
          message: json.message || 'Berhasil menyimpan seluruh data & konfigurasi ke Kode Sumber Aplikasi!',
        };
      } else {
        throw new Error('Gagal menyimpan ke server dev.');
      }
    } catch (err: any) {
      console.error('Error saving initial data preset:', err);
      return {
        success: false,
        message: 'Gagal otomatis menyimpan ke source code.',
      };
    }
  }

  private syncTimer: any = null;

  async pollSupabaseData(): Promise<void> {
    if (!isSupabaseConfigured()) return;

    try {
      const remoteRecords = await fetchRecordsFromSupabase();
      if (remoteRecords && Array.isArray(remoteRecords)) {
        // Extract system records (_sys_registers & _sys_fields)
        const sysRegs = remoteRecords.filter((r) => r.registerId === '_sys_registers');
        const sysFields = remoteRecords.filter((r) => r.registerId === '_sys_fields');
        const userRecords = remoteRecords.filter(
          (r) => r.registerId !== '_sys_registers' && r.registerId !== '_sys_fields'
        );

        // Reconcile system registers from records table
        if (sysRegs.length > 0) {
          const localRegs = getItem<Register[]>(STORAGE_KEYS.REGISTERS, INITIAL_REGISTERS);
          const regMap = new Map<string, Register>();
          localRegs
            .filter((r) => !isRegisterDeleted(r.id || r.code))
            .forEach((r) => regMap.set(r.id, r));

          let regChanged = false;
          sysRegs.forEach((sr) => {
            const sysReg = sr.values as unknown as Register;
            if (sysReg && (sysReg.id || sysReg.code)) {
              const regId = sysReg.id || sysReg.code;
              // Register ini sudah dihapus di perangkat ini -> hapus ulang di remote.
              if (isRegisterDeleted(regId) || isRegisterDeleted(sysReg.code)) {
                void deleteRegisterFromSupabase(regId);
                return;
              }
              const existing = regMap.get(regId) || regMap.get(sysReg.code);
              if (
                !existing ||
                existing.name !== sysReg.name ||
                existing.category !== sysReg.category ||
                existing.isActive !== sysReg.isActive
              ) {
                regMap.set(regId, { ...existing, ...sysReg });
                regChanged = true;
              }
            }
          });

          if (regChanged) {
            const mergedRegs = Array.from(regMap.values()).sort((a, b) => a.displayOrder - b.displayOrder);
            setItem(STORAGE_KEYS.REGISTERS, mergedRegs);
            notifyListeners();
          }
        }

        // Reconcile system fields from records table
        if (sysFields.length > 0) {
          let currentFields = getItem<RegisterField[]>(STORAGE_KEYS.FIELDS, INITIAL_FIELDS);
          currentFields = currentFields.filter((f) => !isFieldDeleted(f.id));
          let fieldChanged = false;

          // Track which registerIds have been updated via master snapshot
          const handledRegIds = new Set<string>();

          // 1. Process master register field snapshots (sys_regfields_<regId>) for atomic structure updates across devices
          const masterSnaps = sysFields.filter(
            (sf) => sf.id.startsWith('sys_regfields_') || (sf.values as any)?._is_master_fields
          );

          masterSnaps.forEach((sf) => {
            const vals = sf.values as any;
            if (vals && vals._is_master_fields && vals.registerId && Array.isArray(vals.fieldsList)) {
              const regId = vals.registerId;
              const remoteRegFields = (vals.fieldsList as RegisterField[])
                .filter((f) => !isFieldDeleted(f.id))
                .map((f) => ({
                  ...f,
                  registerId: regId,
                  groupHeader: f.groupHeader ? f.groupHeader.trim() : undefined,
                }));

              handledRegIds.add(regId);

              const currentLocalForReg = currentFields.filter((f) => f.registerId === regId);
              const localStr = JSON.stringify(currentLocalForReg);
              const remoteStr = JSON.stringify(remoteRegFields);

              if (localStr !== remoteStr) {
                const otherRegsFields = currentFields.filter((f) => f.registerId !== regId);
                currentFields = [...otherRegsFields, ...remoteRegFields];
                fieldChanged = true;
              }
            }
          });

          // 2. Process individual sys_field_ records ONLY for registers not handled by a master snapshot
          const fieldMap = new Map<string, RegisterField>();
          currentFields.forEach((f) => fieldMap.set(f.id, f));

          sysFields.forEach((sf) => {
            if (sf.id.startsWith('sys_regfields_')) return;
            const sysField = sf.values as unknown as RegisterField;
            if (sysField && sysField.id) {
              // Kolom yang sudah dihapus di perangkat ini: jangan dimasukkan
              // lagi, dan hapus ulang di remote.
              if (isFieldDeleted(sysField.id)) {
                void deleteFieldFromSupabase(sysField.id);
                return;
              }
              const regId = sysField.registerId || sysField.id.split('_')[1];
              if (regId && handledRegIds.has(regId)) return; // Skip if register was handled by master snapshot

              const existing = fieldMap.get(sysField.id);
              const normGroupHeader = sysField.groupHeader ? sysField.groupHeader.trim() : undefined;
              if (
                !existing ||
                existing.fieldLabel !== sysField.fieldLabel ||
                existing.fieldType !== sysField.fieldType ||
                existing.displayOrder !== sysField.displayOrder ||
                existing.isActive !== sysField.isActive ||
                existing.groupHeader !== normGroupHeader
              ) {
                fieldMap.set(sysField.id, {
                  ...existing,
                  ...sysField,
                  groupHeader: normGroupHeader,
                });
                fieldChanged = true;
              }
            }
          });

          if (fieldChanged) {
            const mergedFields = Array.from(fieldMap.values()).sort((a, b) => a.displayOrder - b.displayOrder);
            setItem(STORAGE_KEYS.FIELDS, mergedFields);
            notifyListeners();
          }
        }

        const localRecords = getItem<RecordItem[]>(STORAGE_KEYS.RECORDS, INITIAL_RECORDS);

        // Build remote map for user records
        const remoteMap = new Map<string, RecordItem>();
        userRecords.forEach((r) => {
          // Baris yang sudah dihapus di perangkat ini tidak boleh hidup lagi,
          // walaupun Supabase masih menyimpannya (mis. delete remote gagal).
          if (isTombstoned(r.id)) {
            void deleteRecordFromSupabase(r.id).then((ok) => {
              if (ok) clearTombstone(r.id);
            });
            return;
          }
          if (!r.deletedAt) {
            remoteMap.set(r.id, { ...r, _synced: true });
          }
        });

        const mergedRecords: RecordItem[] = [];
        let hasChange = false;

        // Reconcile local records
        for (const loc of localRecords) {
          if (loc.deletedAt) {
            hasChange = true;
            continue; // Purge deleted
          }

          // Sudah dihapus di perangkat ini -> jangan pernah dipertahankan.
          if (isTombstoned(loc.id)) {
            hasChange = true;
            continue;
          }

          const rem = remoteMap.get(loc.id);
          if (rem) {
            // Record exists in both remote & local
            const locTime = new Date(loc.updatedAt || loc.createdAt).getTime();
            const remTime = new Date(rem.updatedAt || rem.createdAt).getTime();

            if (remTime > locTime) {
              mergedRecords.push({ ...rem, _synced: true });
              hasChange = true;
            } else {
              mergedRecords.push({ ...loc, _synced: true });
            }
            remoteMap.delete(loc.id); // Handled
          } else {
            // Record is in local, but MISSING in remote!
            if (loc._synced) {
              // It was previously synced to Supabase, but now absent from Remote -> DELETED BY ANOTHER DEVICE!
              hasChange = true;
              // Do NOT push to mergedRecords, effectively removing it locally
            } else {
              // Record was created locally while offline -> Push to Supabase!
              syncRecordToSupabase(loc);
              mergedRecords.push({ ...loc, _synced: true });
            }
          }
        }

        // Add any new remote records created by other devices
        for (const newRemote of remoteMap.values()) {
          mergedRecords.push({ ...newRemote, _synced: true });
          hasChange = true;
        }

        if (hasChange || mergedRecords.length !== localRecords.length) {
          // AUTO-COLLISION RESOLUTION: Check for duplicate no_urut per register
          const registerGroups: Record<string, RecordItem[]> = {};
          mergedRecords.forEach((r) => {
            if (!r.deletedAt) {
              if (!registerGroups[r.registerId]) registerGroups[r.registerId] = [];
              registerGroups[r.registerId].push(r);
            }
          });

          let collisionFixed = false;
          Object.keys(registerGroups).forEach((regId) => {
            const items = registerGroups[regId];
            const seenNoUrut = new Map<string, RecordItem>();
            let highestSeq = 0;

            items.forEach((item) => {
              const seq = item.values?._sequence_number || parseInt(String(item.values?.no_urut || '0'), 10) || 0;
              if (seq > highestSeq) highestSeq = seq;
            });

            // Sort by createdAt ascending
            items.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

            items.forEach((item) => {
              const noUrutStr = item.values?.no_urut ? String(item.values.no_urut).trim() : '';
              if (!noUrutStr) return;

              if (seenNoUrut.has(noUrutStr)) {
                highestSeq++;
                const newSeqNum = highestSeq;
                const newNoUrut = formatSequenceNumber(newSeqNum);

                item.values = {
                  ...item.values,
                  _sequence_number: newSeqNum,
                  no_urut: newNoUrut,
                };
                item.updatedAt = new Date().toISOString();
                item._synced = true;
                collisionFixed = true;

                seenNoUrut.set(newNoUrut, item);
                syncRecordToSupabase(item);
              } else {
                seenNoUrut.set(noUrutStr, item);
              }
            });
          });

          if (collisionFixed) {
            hasChange = true;
          }

          setItem(STORAGE_KEYS.RECORDS, mergedRecords);
          notifyListeners();
        }
      }

      const remoteLogs = await fetchAuditLogsFromSupabase();
      if (remoteLogs && Array.isArray(remoteLogs)) {
        const localLogs = getItem<AuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []);
        if (remoteLogs.length !== localLogs.length) {
          setItem(STORAGE_KEYS.AUDIT_LOGS, remoteLogs);
          notifyListeners();
        }
      }

      const remoteUsers = await fetchUsersFromSupabase();
      if (remoteUsers && Array.isArray(remoteUsers) && remoteUsers.length > 0) {
        const localUsers = getItem<User[]>(STORAGE_KEYS.USERS, INITIAL_USERS);
        if (remoteUsers.length !== localUsers.length) {
          setItem(STORAGE_KEYS.USERS, remoteUsers);
          notifyListeners();
        }
      }

      const remoteRegisters = await fetchRegistersFromSupabase();
      if (remoteRegisters && Array.isArray(remoteRegisters) && remoteRegisters.length > 0) {
        const localRegs = getItem<Register[]>(STORAGE_KEYS.REGISTERS, INITIAL_REGISTERS);
        const regMap = new Map<string, Register>();
        localRegs
          .filter((r) => !isRegisterDeleted(r.id || r.code))
          .forEach((r) => regMap.set(r.id, r));

        let regChanged = false;
        remoteRegisters.forEach((remReg) => {
          // Register yang sudah dihapus lokal: jangan dihidupkan lagi,
          // malah bersihkan di remote.
          if (isRegisterDeleted(remReg.id) || isRegisterDeleted(remReg.code)) {
            void deleteRegisterFromSupabase(remReg.id);
            return;
          }
          const existing = regMap.get(remReg.id) || regMap.get(remReg.code);
          if (
            !existing ||
            existing.name !== remReg.name ||
            existing.category !== remReg.category ||
            existing.isActive !== remReg.isActive
          ) {
            regMap.set(remReg.id, { ...existing, ...remReg });
            regChanged = true;
          }
        });

        if (regChanged) {
          const mergedRegs = Array.from(regMap.values()).sort((a, b) => a.displayOrder - b.displayOrder);
          setItem(STORAGE_KEYS.REGISTERS, mergedRegs);
          notifyListeners();
        }
      }

      const remoteFields = await fetchFieldsFromSupabase();
      if (remoteFields && Array.isArray(remoteFields) && remoteFields.length > 0) {
        const localFields = getItem<RegisterField[]>(STORAGE_KEYS.FIELDS, INITIAL_FIELDS);
        const fieldMap = new Map<string, RegisterField>();
        localFields
          .filter((f) => !isFieldDeleted(f.id))
          .forEach((f) => fieldMap.set(f.id, f));

        let fieldChanged = false;
        remoteFields.forEach((remField) => {
          // Kolom yang sudah dihapus lokal tidak boleh kembali.
          if (isFieldDeleted(remField.id)) {
            void deleteFieldFromSupabase(remField.id);
            return;
          }
          const existing = fieldMap.get(remField.id);
          if (
            !existing ||
            existing.fieldLabel !== remField.fieldLabel ||
            existing.fieldType !== remField.fieldType ||
            existing.displayOrder !== remField.displayOrder ||
            existing.isActive !== remField.isActive ||
            existing.groupHeader !== remField.groupHeader
          ) {
            fieldMap.set(remField.id, { ...existing, ...remField });
            fieldChanged = true;
          }
        });

        if (fieldChanged) {
          const mergedFields = Array.from(fieldMap.values()).sort((a, b) => a.displayOrder - b.displayOrder);
          setItem(STORAGE_KEYS.FIELDS, mergedFields);
          notifyListeners();
        }
      }
    } catch (e) {
      console.warn('Poll Supabase data warning:', e);
    }
  }

  setupAutoSyncListeners(): void {
    if (typeof window === 'undefined') return;

    if (!this.syncTimer) {
      this.syncTimer = setInterval(() => {
        this.pollSupabaseData();
      }, 3000);
    }

    window.addEventListener('focus', () => {
      this.pollSupabaseData();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.pollSupabaseData();
      }
    });
  }

  // Initial sync and Realtime listener with Supabase
  async initSupabaseSync(): Promise<void> {
    if (!isSupabaseConfigured()) return;

    try {
      this.setupAutoSyncListeners();

      // 1. Fetch remote users and merge
      const remoteUsers = await fetchUsersFromSupabase();
      if (remoteUsers && remoteUsers.length > 0) {
        setItem(STORAGE_KEYS.USERS, remoteUsers);
      } else {
        // Push initial users to remote
        const localUsers = this.getUsers();
        for (const u of localUsers) {
          await syncUserToSupabase(u);
        }
      }

      // 2. Fetch remote records
      const remoteRecords = await fetchRecordsFromSupabase();
      if (remoteRecords && Array.isArray(remoteRecords)) {
        const userRecords = remoteRecords.filter(
          (r) => r.registerId !== '_sys_registers' && r.registerId !== '_sys_fields'
        );
        if (userRecords.length > 0) {
          // Jangan menimpa seluruh daftar dengan versi remote: baris yang sudah
          // dihapus lokal (tombstone) akan ikut masuk kembali.
          setItem(
            STORAGE_KEYS.RECORDS,
            userRecords.filter((r) => !isTombstoned(r.id))
          );
        } else if (remoteRecords.length === 0) {
          // Push local initial records to remote if table is completely empty on Supabase
          const localRecords = this.getAllRecords();
          for (const r of localRecords) {
            await syncRecordToSupabase(r);
          }
        }
      }

      // 3. Fetch remote audit logs
      const remoteLogs = await fetchAuditLogsFromSupabase();
      if (remoteLogs && remoteLogs.length > 0) {
        setItem(STORAGE_KEYS.AUDIT_LOGS, remoteLogs);
      }

      // 4. Fetch remote registers
      const remoteRegisters = await fetchRegistersFromSupabase();
      const localRegs = this.getRegisters();

      if (remoteRegisters && remoteRegisters.length > 0) {
        const regMap = new Map<string, Register>();
        localRegs.forEach((r) => regMap.set(r.id, r));
        remoteRegisters.forEach((remReg) => {
          // Register yang sudah dihapus lokal jangan dihidupkan kembali.
          if (isRegisterDeleted(remReg.id) || isRegisterDeleted(remReg.code)) {
            void deleteRegisterFromSupabase(remReg.id);
            return;
          }
          const existing = regMap.get(remReg.id) || regMap.get(remReg.code);
          regMap.set(remReg.id, { ...existing, ...remReg });
        });
        const mergedRegs = Array.from(regMap.values()).sort((a, b) => a.displayOrder - b.displayOrder);
        setItem(STORAGE_KEYS.REGISTERS, mergedRegs);
      } else if (remoteRegisters) {
        for (const reg of localRegs) {
          await syncRegisterToSupabase(reg);
        }
      }

      // 5. Fetch remote fields
      const remoteFields = await fetchFieldsFromSupabase();
      const localFields = this.getAllFields();

      if (remoteFields && remoteFields.length > 0) {
        const fieldMap = new Map<string, RegisterField>();
        localFields.forEach((f) => fieldMap.set(f.id, f));
        remoteFields.forEach((remField) => {
          // Kolom yang sudah dihapus lokal jangan dihidupkan kembali.
          if (isFieldDeleted(remField.id)) {
            void deleteFieldFromSupabase(remField.id);
            return;
          }
          const existing = fieldMap.get(remField.id);
          const normRemGroup = remField.groupHeader ? remField.groupHeader.trim() : undefined;
          fieldMap.set(remField.id, {
            ...existing,
            ...remField,
            groupHeader: normRemGroup || existing?.groupHeader,
          });
        });
        const mergedFields = Array.from(fieldMap.values()).sort((a, b) => a.displayOrder - b.displayOrder);
        setItem(STORAGE_KEYS.FIELDS, mergedFields);
      } else if (remoteFields) {
        await syncFieldsToSupabase(localFields);
      }

      notifyListeners();

      // 6. Subscribe to Realtime Postgres Changes
      subscribeSupabaseRealtime(
        () => this.pollSupabaseData(),
        () => this.pollSupabaseData(),
        () => this.pollSupabaseData(),
        () => this.pollSupabaseData(),
        () => this.pollSupabaseData()
      );
    } catch (err) {
      console.error('Supabase initial sync error:', err);
    }
  }
}

export const store = new DataStore();
store.initSupabaseSync();
