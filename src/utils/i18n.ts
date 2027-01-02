export type Language = 'id' | 'en';

const LANGUAGE_STORAGE_KEY = 'app_language_v1';

export function getLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved === 'en' || saved === 'id') return saved;
  } catch (e) {
    console.error('Failed to get language:', e);
  }
  return 'id';
}

export function setLanguage(lang: Language): void {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    window.dispatchEvent(new Event('language_changed'));
  } catch (e) {
    console.error('Failed to set language:', e);
  }
}

export const translations: Record<Language, Record<string, string>> = {
  id: {
    // Navbar & Header
    'app.title': 'SISBINOPS',
    'app.subtitle': 'Sistem Informasi Pembinaan Operasi • Register & Rekapitulasi Digital Polri',
    'app.logout': 'Keluar',
    'app.role.admin': 'Administrator',
    'app.role.user': 'Operator',
    'app.lang': 'Bahasa',

    // Sidebar
    'nav.system_engine': 'System Engine',
    'nav.dashboard': 'Beranda',
    'nav.rekap': 'Rekap',
    'nav.search': 'Cari',
    'nav.primary_registers': 'Register utama',
    'nav.extra_registers': 'Register tambahan',
    'nav.sys_admin': 'Administrasi',
    'nav.configure_columns': 'Kolom register',
    'nav.audit_trails': 'Riwayat perubahan',
    'nav.user_management': 'Pengguna',
    'nav.import_export': 'Impor dan ekspor',

    'nav.rekap_settings': 'Kolom rekap',
    'nav.database': 'Database',
    'nav.search_hint': 'Cari nama, LP, SPDP, tahanan',
    'nav.collapse': 'Ciutkan menu',
    'nav.expand': 'Lebarkan menu',
    'nav.open_menu': 'Buka menu',
    'nav.close_menu': 'Tutup menu',
    'nav.reload': 'Muat ulang data',
    'nav.switch_language': 'Ganti bahasa ke Inggris',

    // Dashboard
    'dash.title': 'Data Register & Sistem Ekstraksi Dinamis',
    'dash.subtitle': 'Kelola data 37 register perkara Reskrim secara terpadu dan efisien.',
    'dash.registered_registers': 'REGISTER TERDAFTAR',
    'dash.total_records': 'TOTAL RECORD DATA',
    'dash.active_rekap_cols': 'KOLOM REKAP AKTIF',
    'dash.audit_logs': 'LOG EVENT AUDIT',
    'dash.quick_access_b': 'Quick Access Register Utama (B1 – B19)',
    'dash.quick_access_r': 'Quick Access Register Tambahan (R20 – R37)',
    'dash.show_all_b': 'Tampilkan Seluruh B1 – B19',
    'dash.show_less': 'Ciutkan Tampikan',
    'dash.show_all_r': 'Tampilkan Seluruh R20 – R37',
    'dash.open_grid': 'Buka Data Grid',
    'dash.filter_register': 'Filter / Pilih Register:',
    'dash.all_b_registers': 'Semua Register B1–B19',
    'dash.all_r_registers': 'Semua Register R20–R37',

    // Register View
    'reg.add_data': 'Tambah Data Baru',
    'reg.search_placeholder': 'Cari data di register...',
    'reg.no_urut': 'No. Urut',
    'reg.actions': 'Aksi',
    'reg.edit': 'Edit',
    'reg.delete': 'Hapus',
    'reg.delete_confirm': 'Apakah Anda yakin ingin menghapus record ini?',
    'reg.access_denied_delete': 'Akses Ditolak: Hanya Administrator yang dapat menghapus data record.',
    'reg.sort_by': 'Urutkan:',
    'reg.sort_seq_asc': 'No. Urut Terkecil (001 → 999)',
    'reg.sort_seq_desc': 'No. Urut Terbesar (999 → 001)',
    'reg.sort_date_desc': 'Tanggal Terbaru',
    'reg.sort_date_asc': 'Tanggal Terlama',

    // User Management
    'user.title': 'Manajemen Akun User & Hak Akses',
    'user.subtitle': 'Kelola pengguna sistem, peran hak akses, dan kredensial secara aman.',
    'user.access_denied_msg': 'Akses Terbatas: Hanya Administrator yang berhak mengubah kredensial user atau melihat kata sandi.',
    'user.passwords_masked_notice': 'Password disembunyikan / dienkripsi demi keamanan.',
    'user.show_password': 'Lihat Password',
    'user.hide_password': 'Sembunyikan',
    'user.switch_account': 'Ganti Akun ke User Ini',
    'user.admin_only_switch': 'Hanya Admin yang dapat berganti ke akun lain.',
    'user.add_user': 'Tambah User Baru',

    // Common
    'common.cancel': 'Batal',
    'common.save': 'Simpan',
    'common.close': 'Tutup',
    'common.search': 'Cari',
  },
  en: {
    // Navbar & Header
    'app.title': 'SISBINOPS',
    'app.subtitle': 'Operations Development Information System • Digital Register & Recapitulation Polri',
    'app.logout': 'Sign Out',
    'app.role.admin': 'Administrator',
    'app.role.user': 'Operator',
    'app.lang': 'Language',

    // Sidebar
    'nav.system_engine': 'System Engine',
    'nav.dashboard': 'Home',
    'nav.rekap': 'Recap',
    'nav.search': 'Search',
    'nav.primary_registers': 'Main registers',
    'nav.extra_registers': 'Extra registers',
    'nav.sys_admin': 'Administration',
    'nav.configure_columns': 'Register columns',
    'nav.audit_trails': 'Change history',
    'nav.user_management': 'Users',
    'nav.import_export': 'Import and export',

    'nav.rekap_settings': 'Recap columns',
    'nav.database': 'Database',
    'nav.search_hint': 'Search names, LP, SPDP, detainees',
    'nav.collapse': 'Collapse menu',
    'nav.expand': 'Expand menu',
    'nav.open_menu': 'Open menu',
    'nav.close_menu': 'Close menu',
    'nav.reload': 'Reload data',
    'nav.switch_language': 'Switch language to Indonesian',

    // Dashboard
    'dash.title': 'Data Register & Dynamic Extraction System',
    'dash.subtitle': 'Manage 37 crime investigation registers efficiently with unified tools.',
    'dash.registered_registers': 'REGISTERED BOOKS',
    'dash.total_records': 'TOTAL DATA RECORDS',
    'dash.active_rekap_cols': 'ACTIVE REKAP COLS',
    'dash.audit_logs': 'AUDIT LOG EVENTS',
    'dash.quick_access_b': 'Primary Registers Quick Access (B1 – B19)',
    'dash.quick_access_r': 'Extra Registers Quick Access (R20 – R37)',
    'dash.show_all_b': 'Show All B1 – B19',
    'dash.show_less': 'Show Less',
    'dash.show_all_r': 'Show All R20 – R37',
    'dash.open_grid': 'Open Data Grid',
    'dash.filter_register': 'Filter / Select Register:',
    'dash.all_b_registers': 'All Registers B1–B19',
    'dash.all_r_registers': 'All Registers R20–R37',

    // Register View
    'reg.add_data': 'Add New Record',
    'reg.search_placeholder': 'Search data in register...',
    'reg.no_urut': 'Seq No.',
    'reg.actions': 'Actions',
    'reg.edit': 'Edit',
    'reg.delete': 'Delete',
    'reg.delete_confirm': 'Are you sure you want to delete this record?',
    'reg.access_denied_delete': 'Access Denied: Only Administrators are allowed to delete records.',
    'reg.sort_by': 'Sort By:',
    'reg.sort_seq_asc': 'Seq No. Smallest (001 → 999)',
    'reg.sort_seq_desc': 'Seq No. Largest (999 → 001)',
    'reg.sort_date_desc': 'Newest Date First',
    'reg.sort_date_asc': 'Oldest Date First',

    // User Management
    'user.title': 'User Management & Access Rights',
    'user.subtitle': 'Manage system users, access roles, and user credentials securely.',
    'user.access_denied_msg': 'Restricted Access: Only Administrators can view plain passwords or alter user credentials.',
    'user.passwords_masked_notice': 'Passwords are hidden/masked for security compliance.',
    'user.show_password': 'Show Password',
    'user.hide_password': 'Hide Password',
    'user.switch_account': 'Switch To This User',
    'user.admin_only_switch': 'Only Administrators can switch account profiles.',
    'user.add_user': 'Add New User',

    // Common
    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'common.close': 'Close',
    'common.search': 'Search',
  },
};

export function t(key: string, fallback?: string): string {
  const lang = getLanguage();
  return translations[lang]?.[key] || fallback || key;
}
