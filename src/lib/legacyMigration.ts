import {
  AuditLog,
  RekapColumnConfig,
  RecordItem,
  Register,
  RegisterField,
  User,
} from '../types';
import {
  upsertRegistersToSupabase,
  upsertFieldsToSupabase,
  upsertRecordsToSupabase,
  upsertRekapConfigsToSupabase,
  upsertUserToSupabase,
  upsertAuditLogToSupabase,
  setPasswordInSupabase,
} from './supabase';

// ---------------------------------------------------------------------------
// One-time migration of the legacy browser database.
//
// Older versions of the app kept users/registers/fields/records/rekap in
// localStorage. The current app treats Supabase as the only database, but it
// must not throw away data that only exists in the browser yet.
//
// Flow:
//   - read the legacy keys into memory on startup (do NOT delete them yet);
//   - if Supabase has no register catalog, upload the legacy data;
//   - only after a successful upload, remove the legacy keys.
//
// If Supabase is not configured, or the SQL install has not been run, the
// legacy keys are left untouched so the migration can retry later.
// ---------------------------------------------------------------------------

const LEGACY_KEYS = {
  USERS: 'app_data_users_v4',
  REGISTERS: 'app_data_registers_v1',
  FIELDS: 'app_data_fields_v3',
  RECORDS: 'app_data_records_v3',
  REKAP_CONFIGS: 'app_data_rekap_configs_v1',
  AUDIT_LOGS: 'app_data_audit_logs_v1',
};

export interface LegacySnapshot {
  users: User[];
  registers: Register[];
  fields: RegisterField[];
  records: RecordItem[];
  rekapConfigs: RekapColumnConfig[];
  auditLogs: AuditLog[];
}

function readArray<T>(key: string): T[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

/** Read the legacy browser database. Returns null when there is no data. */
export function readLegacySnapshot(): LegacySnapshot | null {
  const snapshot: LegacySnapshot = {
    users: readArray<User>(LEGACY_KEYS.USERS),
    registers: readArray<Register>(LEGACY_KEYS.REGISTERS),
    fields: readArray<RegisterField>(LEGACY_KEYS.FIELDS),
    records: readArray<RecordItem>(LEGACY_KEYS.RECORDS).filter(
      (r) => !String(r.registerId || '').startsWith('_sys_')
    ),
    rekapConfigs: readArray<RekapColumnConfig>(LEGACY_KEYS.REKAP_CONFIGS),
    auditLogs: readArray<AuditLog>(LEGACY_KEYS.AUDIT_LOGS),
  };

  const hasData =
    snapshot.users.length > 0 ||
    snapshot.registers.length > 0 ||
    snapshot.fields.length > 0 ||
    snapshot.records.length > 0 ||
    snapshot.rekapConfigs.length > 0;

  return hasData ? snapshot : null;
}

/**
 * Upload a legacy snapshot to Supabase.
 *
 * Returns true only when every core table (registers, fields, records, rekap,
 * users) was written successfully. Audit logs and re-imported passwords are
 * best-effort, because older projects may not have the auth RPC installed yet.
 */
export async function importLegacySnapshotToSupabase(
  snapshot: LegacySnapshot
): Promise<boolean> {
  let ok = true;

  // Registers first so fields always point at an existing catalog row.
  if (snapshot.registers.length > 0) {
    ok = (await upsertRegistersToSupabase(snapshot.registers)) && ok;
  }
  if (snapshot.fields.length > 0) {
    ok = (await upsertFieldsToSupabase(snapshot.fields)) && ok;
  }
  if (snapshot.rekapConfigs.length > 0) {
    ok = (await upsertRekapConfigsToSupabase(snapshot.rekapConfigs)) && ok;
  }
  if (snapshot.records.length > 0) {
    ok = (await upsertRecordsToSupabase(snapshot.records)) && ok;
  }

  for (const user of snapshot.users) {
    const userOk = await upsertUserToSupabase(user);
    ok = ok && userOk;
  }

  // Best effort: restore legacy passwords through the server-side hash RPC.
  // If the RPC is not installed yet the account still exists and an admin can
  // reset the password from User Management.
  for (const user of snapshot.users) {
    if (user.password) {
      await setPasswordInSupabase(user.id, user.password);
    }
  }

  // Best effort: audit history is useful but not required for the app to run.
  for (const log of snapshot.auditLogs.slice(0, 200)) {
    await upsertAuditLogToSupabase(log);
  }

  return ok;
}
