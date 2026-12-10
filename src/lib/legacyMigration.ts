import { AuditLog, RecordItem, RekapColumnConfig, Register, RegisterField, User } from '../types';
import {
  syncRecordsToSupabase,
  syncUsersToSupabase,
  syncRegistersToSupabase,
  syncFieldsToSupabase,
  syncRekapConfigsToSupabase,
  syncAuditLogToSupabase,
} from './supabase';

// ---------------------------------------------------------------------------
// One-time migration of data that older versions of the app kept in the
// browser (localStorage). The app NEVER writes to localStorage - this module
// only reads the legacy keys, pushes them to Supabase, then deletes them so the
// browser stops acting as a database.
// ---------------------------------------------------------------------------

const LEGACY_KEYS = {
  USERS: 'app_data_users_v4',
  REGISTERS: 'app_data_registers_v1',
  FIELDS: 'app_data_fields_v3',
  RECORDS: 'app_data_records_v3',
  REKAP_CONFIGS: 'app_data_rekap_configs_v1',
  AUDIT_LOGS: 'app_data_audit_logs_v1',
  CURRENT_USER: 'app_data_current_user_v4',
  IS_AUTH: 'app_data_is_auth_v4',
  SEQUENCES: 'app_data_sequences_v1',
  DELETED_IDS: 'app_data_deleted_record_ids_v1',
};

const ALL_LEGACY_KEYS = Object.values(LEGACY_KEYS);

function readLegacy<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function hasLegacyLocalStorageData(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return ALL_LEGACY_KEYS.some((key) => localStorage.getItem(key) !== null);
  } catch {
    return false;
  }
}

function clearLegacyLocalStorageData(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    ALL_LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    // ignore
  }
}

/**
 * Push data from the legacy localStorage database into Supabase.
 * Returns true when something was actually migrated.
 *
 * Only call this on an empty Supabase database, otherwise remote data could be
 * overwritten by stale browser data.
 */
export async function migrateLegacyLocalStorageToSupabase(): Promise<boolean> {
  if (!hasLegacyLocalStorageData()) return false;

  const users = readLegacy<User[]>(LEGACY_KEYS.USERS) || [];
  const registers = readLegacy<Register[]>(LEGACY_KEYS.REGISTERS) || [];
  const fields = readLegacy<RegisterField[]>(LEGACY_KEYS.FIELDS) || [];
  const records = readLegacy<RecordItem[]>(LEGACY_KEYS.RECORDS) || [];
  const rekapConfigs = readLegacy<RekapColumnConfig[]>(LEGACY_KEYS.REKAP_CONFIGS) || [];
  const auditLogs = readLegacy<AuditLog[]>(LEGACY_KEYS.AUDIT_LOGS) || [];

  let anythingPushed = false;
  let allWritesOk = true;

  if (users.length > 0) {
    const ok = await syncUsersToSupabase(users);
    anythingPushed = ok || anythingPushed;
    allWritesOk = allWritesOk && ok;
  }
  if (registers.length > 0) {
    const ok = await syncRegistersToSupabase(registers);
    anythingPushed = ok || anythingPushed;
    allWritesOk = allWritesOk && ok;
  }
  if (fields.length > 0) {
    const ok = await syncFieldsToSupabase(fields);
    anythingPushed = ok || anythingPushed;
    allWritesOk = allWritesOk && ok;
  }
  if (records.length > 0) {
    const ok = await syncRecordsToSupabase(records);
    anythingPushed = ok || anythingPushed;
    allWritesOk = allWritesOk && ok;
  }
  if (rekapConfigs.length > 0) {
    const ok = await syncRekapConfigsToSupabase(rekapConfigs);
    anythingPushed = ok || anythingPushed;
    allWritesOk = allWritesOk && ok;
  }

  if (auditLogs.length > 0) {
    for (const log of auditLogs.slice(0, 200)) {
      const ok = await syncAuditLogToSupabase(log);
      allWritesOk = allWritesOk && ok;
    }
    anythingPushed = true;
  }

  // Only remove the legacy browser database after a fully successful migration.
  if (anythingPushed && allWritesOk) {
    clearLegacyLocalStorageData();
  }

  return anythingPushed;
}
