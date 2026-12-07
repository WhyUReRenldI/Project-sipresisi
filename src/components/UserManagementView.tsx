import React, { useState } from 'react';
import { Users, Shield, ShieldAlert, Check, X, UserCheck, Edit3, Plus, KeyRound, Lock, User as UserIcon, Trash2, Eye, EyeOff } from 'lucide-react';
import { store } from '../services/store';
import { User } from '../types';

export const UserManagementView: React.FC = () => {
  const users = store.getUsers();
  const currentUser = store.getCurrentUser();
  const isAdmin = currentUser.role === 'ADMIN';

  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});

  // Edit form states
  const [formData, setFormData] = useState<{
    name: string;
    email: string;
    password: string;
    role: 'ADMIN' | 'USER';
    department: string;
    nrp: string;
  }>({
    name: '',
    email: '',
    password: '',
    role: 'USER',
    department: '',
    nrp: '',
  });

  const handleSwitchUser = (userId: string) => {
    const user = users.find((u) => u.id === userId);
    if (user) {
      store.setCurrentUser(user);
      alert(`Berhasil berganti akun sebagai: ${user.name} (${user.role})`);
    }
  };

  const startEditUser = (user: User) => {
    setEditingUser(user);
    setIsCreating(false);
    setFormData({
      name: user.name,
      email: user.email,
      password: user.password || 'user123',
      role: user.role,
      department: user.department || 'Petugas Operator Reskrim',
      nrp: user.nrp || '8501023',
    });
  };

  const startCreateUser = () => {
    setEditingUser(null);
    setIsCreating(true);
    setFormData({
      name: `user${users.length}`,
      email: `user${users.length}`,
      password: 'user123',
      role: 'USER',
      department: 'Petugas Subdit Reskrim',
      nrp: `850${Math.floor(1000 + Math.random() * 9000)}`,
    });
  };

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingUser) {
      store.updateUser(editingUser.id, {
        name: formData.name,
        email: formData.email,
        password: formData.password,
        role: formData.role,
        department: formData.department,
        nrp: formData.nrp,
      });
      setFeedbackMsg(`Berhasil memperbarui data & password untuk user "${formData.name}"!`);
      setTimeout(() => setFeedbackMsg(null), 3000);
    } else if (isCreating) {
      store.addUser({
        name: formData.name,
        email: formData.email,
        password: formData.password,
        role: formData.role,
        department: formData.department,
        nrp: formData.nrp,
      });
      setFeedbackMsg(`Berhasil membuat akun user baru "${formData.name}"!`);
      setTimeout(() => setFeedbackMsg(null), 3000);
    }
    setEditingUser(null);
    setIsCreating(false);
  };

  const handleDeleteUser = (userId: string, name: string) => {
    setDeleteTarget({ id: userId, name });
  };

  const confirmDeleteUser = () => {
    if (!deleteTarget) return;
    store.deleteUser(deleteTarget.id);
    setFeedbackMsg(`Akun "${deleteTarget.name}" telah dihapus.`);
    setDeleteTarget(null);
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  const togglePasswordVisibility = (userId: string) => {
    setShowPasswords((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto font-sans relative">
      {feedbackMsg && (
        <div className="p-3 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-bold animate-fade-in">
          {feedbackMsg}
        </div>
      )}

      {/* Header */}
      <div className="border-b border-gray-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-[#1a1c1e]">
              Pengaturan Akun User & Hak Akses
            </h1>
            <span className="bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-600 rounded border border-blue-200 font-mono">
              Admin Engine
            </span>
          </div>
          <p className="mt-1 text-xs text-gray-500 font-medium">
            Kelola nama user, username login, kata sandi (password), unit kerja, dan otoritas sistem.
          </p>
        </div>

        {isAdmin && (
          <button
            onClick={startCreateUser}
            className="self-start sm:self-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs font-mono flex items-center gap-1.5 transition"
          >
            <Plus className="h-4 w-4" />
            <span>TAMBAH AKUN USER</span>
          </button>
        )}
      </div>

      {!isAdmin && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3 text-amber-900 text-xs font-medium">
          <ShieldAlert className="h-5 w-5 text-amber-600 shrink-0" />
          <p>
            <strong>Akses Terbatas:</strong> Anda sedang beroperasi sebagai <span className="underline font-bold">Operator User</span>. Password akun disembunyikan dan fitur ubah/hapus akun ditutup demi keamanan sistem.
          </p>
        </div>
      )}

      {/* Users List Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {users.map((u) => {
          const isActive = currentUser.id === u.id;
          const showPass = showPasswords[u.id];

          return (
            <div
              key={u.id}
              className={`rounded-xl border p-5 transition flex flex-col justify-between space-y-3 ${
                isActive
                  ? 'border-blue-500 bg-blue-50/40 shadow-xs'
                  : 'border-gray-200 bg-white shadow-2xs'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-extrabold text-[#1a1c1e] text-base">{u.name}</h2>
                      {isActive && (
                        <span className="rounded bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase font-mono">
                          SESI AKTIF
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-600 font-medium mt-0.5">{u.department}</p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10px] font-bold font-mono ${
                      u.role === 'ADMIN'
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-blue-100 text-blue-800 border border-blue-200'
                    }`}
                  >
                    <Shield className="h-3 w-3" />
                    <span>{u.role === 'ADMIN' ? 'ADMIN UTAMA' : 'USER BIASA'}</span>
                  </span>
                </div>

                {/* Details Box */}
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200/80 text-xs font-mono space-y-1.5 text-gray-700">
                  <div className="flex justify-between items-center">
                    <span className="text-gray-500">Username:</span>
                    <span className="font-bold text-gray-900 bg-white px-2 py-0.5 rounded border border-gray-200">
                      {u.email}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-gray-500">Password:</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-gray-900 bg-white px-2 py-0.5 rounded border border-gray-200">
                        {isAdmin && showPass ? u.password || 'user123' : '••••••••'}
                      </span>
                      {isAdmin ? (
                        <button
                          type="button"
                          onClick={() => togglePasswordVisibility(u.id)}
                          className="text-gray-400 hover:text-gray-700 p-0.5"
                          title="Tampilkan Password (Admin Only)"
                        >
                          {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      ) : (
                        <span className="text-[10px] text-amber-700 bg-amber-50 px-1 py-0.5 rounded border border-amber-200 font-mono" title="Di-enkripsi untuk Operator Biasa">
                          🔒 Encrypted
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-gray-500">NRP:</span>
                    <span className="text-gray-800">{u.nrp || '8501023'}</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                {isActive ? (
                  <span className="text-[11px] font-mono text-emerald-600 font-bold flex items-center gap-1">
                    ✓ Akun Digunakan Sekarang
                  </span>
                ) : (
                  <span className="text-[11px] font-mono text-gray-400">
                    Akun Terdaftar
                  </span>
                )}

                {isAdmin && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => startEditUser(u)}
                      className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition font-mono flex items-center gap-1"
                      title="Edit Nama & Password"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>EDIT / SETTING</span>
                    </button>
                    {users.length > 1 && !isActive && (
                      <button
                        onClick={() => handleDeleteUser(u.id, u.name)}
                        className="rounded-lg bg-red-50 border border-red-200 p-1.5 text-xs text-red-600 hover:bg-red-100 transition"
                        title="Hapus Akun"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Edit or Create User Modal Form */}
      {(editingUser || isCreating) && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-lg w-full p-6 space-y-5 relative animate-in fade-in zoom-in duration-200">
            <button
              onClick={() => {
                setEditingUser(null);
                setIsCreating(false);
              }}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-700 p-1"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-gray-100 pb-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white font-bold">
                <Edit3 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  {isCreating ? 'Tambah Akun User Baru' : `Pengaturan User: ${editingUser?.name}`}
                </h3>
                <p className="text-xs text-gray-500 font-mono">
                  Ubah nama, username login, kata sandi, dan role kewenangan.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-4 text-xs font-mono">
              <div>
                <label className="block font-bold text-gray-700 uppercase mb-1">
                  Nama User / Operator
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="contoh: user1"
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 uppercase mb-1">
                    Username Login
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="contoh: user1"
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 uppercase mb-1">
                    Kata Sandi / Password
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    placeholder="contoh: user123"
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:bg-white focus:border-blue-500 focus:outline-none font-bold text-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 uppercase mb-1">
                    Role / Otoritas System
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) =>
                      setFormData({ ...formData, role: e.target.value as 'ADMIN' | 'USER' })
                    }
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="USER">USER BIASA (Operator)</option>
                    <option value="ADMIN">ADMIN UTAMA (Full Access)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-gray-700 uppercase mb-1">
                    NRP / NIP
                  </label>
                  <input
                    type="text"
                    value={formData.nrp}
                    onChange={(e) => setFormData({ ...formData, nrp: e.target.value })}
                    placeholder="8501023"
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 uppercase mb-1">
                  Jabatan / Subdit / Unit Kerja
                </label>
                <input
                  type="text"
                  value={formData.department}
                  onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                  placeholder="Petugas Subdit 1 Krimum"
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditingUser(null);
                    setIsCreating(false);
                  }}
                  className="px-4 py-2 border border-gray-300 bg-white text-gray-700 rounded-lg font-bold hover:bg-gray-50"
                >
                  BATAL
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-md"
                >
                  SIMPAN PENGATURAN
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Role Permission Matrix */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm space-y-4">
        <h2 className="text-xs font-bold text-[#1a1c1e] uppercase tracking-wider font-mono flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-blue-600" />
          <span>ROLE PERMISSION MATRIX (ADMIN VS OPERATOR)</span>
        </h2>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#141414] text-white uppercase font-bold font-mono text-[10px]">
                <th className="p-3">SYSTEM FEATURE / PERMISSION</th>
                <th className="p-3 text-center text-blue-400 w-32">ADMIN</th>
                <th className="p-3 text-center text-gray-300 w-32">OPERATOR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-mono text-[11px] text-gray-800">
              <tr className="hover:bg-blue-50/40">
                <td className="p-3 font-sans font-bold text-gray-800">Create New Register Record</td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
              </tr>
              <tr className="hover:bg-blue-50/40">
                <td className="p-3 font-sans font-bold text-gray-800">Update Register Record</td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
              </tr>
              <tr className="hover:bg-blue-50/40">
                <td className="p-3 font-sans font-bold text-gray-800">Delete Register Record</td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
                <td className="p-3 text-center"><X className="mx-auto h-4 w-4 text-red-400" /></td>
              </tr>
              <tr className="hover:bg-blue-50/40">
                <td className="p-3 font-sans font-bold text-gray-800">Setting Nama & Password User</td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
                <td className="p-3 text-center"><X className="mx-auto h-4 w-4 text-red-400" /></td>
              </tr>
              <tr className="hover:bg-blue-50/40">
                <td className="p-3 font-sans font-bold text-gray-800">Configure Dynamic Rekap Columns</td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
                <td className="p-3 text-center"><X className="mx-auto h-4 w-4 text-red-400" /></td>
              </tr>
              <tr className="hover:bg-blue-50/40">
                <td className="p-3 font-sans font-bold text-gray-800">View Rekap & Global Search</td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
              </tr>
              <tr className="hover:bg-blue-50/40">
                <td className="p-3 font-sans font-bold text-gray-800">Import & Export Data (CSV / Excel)</td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
                <td className="p-3 text-center"><X className="mx-auto h-4 w-4 text-red-400" /></td>
              </tr>
              <tr className="hover:bg-blue-50/40">
                <td className="p-3 font-sans font-bold text-gray-800">Access System Audit Trails</td>
                <td className="p-3 text-center"><Check className="mx-auto h-4 w-4 text-emerald-600" /></td>
                <td className="p-3 text-center"><X className="mx-auto h-4 w-4 text-red-400" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <div className="p-3 bg-red-100 rounded-xl">
                <Trash2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Hapus Akun User</h3>
                <p className="text-xs text-slate-500">Konfirmasi Hapus</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-red-50 p-3 rounded-xl border border-red-100 font-medium">
              Apakah Anda yakin ingin menghapus akun user <strong className="text-red-700">"{deleteTarget.name}"</strong>?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Batal
              </button>
              <button
                onClick={confirmDeleteUser}
                className="px-5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md transition"
              >
                Ya, Hapus Akun
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
