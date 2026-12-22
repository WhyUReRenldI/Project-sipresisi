export type Role = 'ADMIN' | 'USER';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatar?: string;
  nrp?: string;
  department?: string;
  password?: string;
}

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'datetime'
  | 'time'
  | 'select'
  | 'boolean';

export interface RegisterField {
  id: string;
  registerId: string;
  parentFieldId?: string; // For hierarchical fields (e.g. Penerimaan -> Jenis BB)
  groupHeader?: string;   // For header grouping in tables/forms
  fieldKey: string;
  fieldLabel: string;
  fieldType: FieldType;
  options?: string[];     // Options for select fields
  displayOrder: number;
  isRequired: boolean;
  isSearchable: boolean;
  isRekapSource: boolean;
  isActive: boolean;
}

export interface Register {
  id: string;
  code: string;            // e.g., 'B1', 'B2', ..., 'B19', 'R20', ..., 'R37'
  name: string;            // e.g., 'Buku Register Laporan Polisi'
  category: 'B1-B19' | 'Register Tambahan';
  description?: string;
  displayOrder: number;
  isActive: boolean;
}

export interface RecordItem {
  id: string;
  registerId: string;
  values: Record<string, any>; // fieldKey -> value
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  deletedAt?: string | null;
  refRegisterCode?: string; // Direct reference register code (e.g., 'B1', 'B2')
  refRecordId?: string;     // Direct reference parent record ID
  refKeyValue?: string;     // Direct reference key value (e.g., 'LP/001/I/2026')
  dedupKey?: string | null; // Kunci nomor identitas untuk cegah duplikat
  importBatchId?: string | null; // ID batch impor massal (untuk undo)
  _synced?: boolean;        // Track if record is synchronized with Supabase
}

export interface ImportBatch {
  id: string;
  registerId: string;
  registerCode?: string;
  fileName?: string;
  rowCount: number;
  skippedCount: number;
  importedBy?: string;
  importedById?: string;
  createdAt: string;
  status: 'ACTIVE' | 'UNDONE' | string;
  undoneBy?: string;
  undoneAt?: string | null;
}

export interface RekapColumnConfig {
  id: string;
  label: string;             // Header text in Rekap table (e.g. "B1 - LP")
  sourceRegisterId: string;  // Register ID or Code (e.g., 'B1')
  sourceFieldKey: string;    // Field key (e.g., 'no_lp')
  displayOrder: number;
  isActive: boolean;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  userRole: Role;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'REKAP_CONFIG' | 'IMPORT' | 'EXPORT';
  registerCode: string;
  recordId?: string;
  details: string;
  timestamp: string;
}

export interface SearchResult {
  registerCode: string;
  registerName: string;
  recordId: string;
  fieldKey: string;
  fieldLabel: string;
  value: string;
  recordValues: Record<string, any>;
}
