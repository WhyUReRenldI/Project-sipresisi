import React, { useState } from 'react';
import { store } from '../services/store';
import { User } from '../types';
import { ConfirmDialog, Dialog, Notice, PageHead } from './ui';

// [kemampuan, boleh untuk operator]. Administrator boleh semuanya.
const PERMISSIONS: Array<[string, boolean]> = [
  ['Menambah data register', true],
  ['Mengubah data register', true],
  ['Melihat rekap dan mencari', true],
  ['Menghapus data register', false],
  ['Mengatur akun pengguna', false],
  ['Mengatur kolom rekap', false],
  ['Impor dan ekspor data', false],
  ['Melihat riwayat perubahan', false],
];

export const UserManagementView: React.FC = () => {
  const users = store.getUsers();
  const currentUser = store.getCurrentUser();
  const isAdmin = currentUser?.role === 'ADMIN';

  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [isCreating, setIsCreating] = useState(false);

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

  const startEditUser = (user: User) => {
    setFormError(null);
    setEditingUser(user);
    setIsCreating(false);
    setFormData({
      name: user.name,
      email: user.email,
      // Password tidak pernah dibaca dari server: kosong = tidak diubah.
      password: '',
      role: user.role,
      department: user.department || 'Petugas Operator Reskrim',
      nrp: user.nrp || '',
    });
  };

  const startCreateUser = () => {
    setFormError(null);
    setEditingUser(null);
    setIsCreating(true);
    setFormData({
      name: `user${users.length}`,
      email: `user${users.length}`,
      password: '',
      role: 'USER',
      department: 'Petugas Subdit Reskrim',
      nrp: '',
    });
  };

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const showFeedback = (message: string) => {
    setFeedbackMsg(message);
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  const closeForm = () => {
    setEditingUser(null);
    setIsCreating(false);
    setFormError(null);
  };

  // Form baru ditutup setelah server memastikan perubahan tersimpan.
  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const password = formData.password.trim();
    if (password ? password.length < 8 : isCreating) {
      setFormError('Kata sandi minimal 8 karakter.');
      return;
    }

    const payload = { ...formData, password: password || undefined };
    setFormError(null);
    setIsSaving(true);
    const result = editingUser
      ? await store.updateUser(editingUser.id, payload)
      : await store.addUser(payload);
    setIsSaving(false);
    if (!result.ok) {
      setFormError(result.error || 'Gagal menyimpan. Coba lagi.');
      return;
    }
    showFeedback(
      editingUser
        ? `Akun "${formData.name}" diperbarui${password ? ', termasuk kata sandinya' : ''}.`
        : `Akun "${formData.name}" dibuat.`
    );
    closeForm();
  };

  const handleDeleteUser = (userId: string, name: string) => {
    setFormError(null);
    setDeleteTarget({ id: userId, name });
  };

  const confirmDeleteUser = async () => {
    if (!deleteTarget) return;
    setFormError(null);
    setIsSaving(true);
    const result = await store.deleteUser(deleteTarget.id);
    setIsSaving(false);
    if (!result.ok) {
      setFormError(result.error || 'Gagal menghapus. Coba lagi.');
      return;
    }
    showFeedback(`Akun "${deleteTarget.name}" dihapus.`);
    setDeleteTarget(null);
  };

  const setField = (key: keyof typeof formData) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFormData({ ...formData, [key]: e.target.value });

  const errorBox = formError && (
    <Notice type="error" className="mt-4">
      {formError}
    </Notice>
  );

  return (
    <div>
      <PageHead title="Pengguna" description="Akun yang bisa masuk ke aplikasi dan apa yang boleh mereka lakukan.">
        {isAdmin && (
          <button type="button" className="btn btn-primary" onClick={startCreateUser}>
            Tambah pengguna
          </button>
        )}
      </PageHead>

      {feedbackMsg && (
        <Notice type="ok" className="mt-4">
          {feedbackMsg}
        </Notice>
      )}
      {!isAdmin && (
        <Notice className="mt-4">Anda masuk sebagai operator. Hanya administrator yang bisa mengubah akun.</Notice>
      )}

      <div className="panel mt-5">
        <div className="table-wrap">
          <table className="data-table min-w-[760px]">
            <thead>
              <tr>
                <th>Nama</th>
                <th>Nama pengguna</th>
                <th>Peran</th>
                <th>NRP</th>
                <th>Unit kerja</th>
                {isAdmin && (
                  <th>
                    <span className="sr-only">Tindakan</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = currentUser?.id === u.id;
                return (
                  <tr key={u.id}>
                    <td>
                      <span className="font-medium">{u.name}</span>
                      {isSelf && <span className="muted"> (Anda)</span>}
                    </td>
                    <td>{u.email}</td>
                    <td>{u.role === 'ADMIN' ? 'Administrator' : 'Operator'}</td>
                    <td>{u.nrp || <span className="muted text-xs">Belum diisi</span>}</td>
                    <td>{u.department || <span className="muted text-xs">Belum diisi</span>}</td>
                    {isAdmin && (
                      <td className="whitespace-nowrap !py-2 text-right">
                        <button type="button" className="btn-link" onClick={() => startEditUser(u)}>
                          Ubah
                        </button>
                        {users.length > 1 && !isSelf && (
                          <button
                            type="button"
                            className="btn-link is-danger"
                            onClick={() => handleDeleteUser(u.id, u.name)}
                          >
                            Hapus
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <section className="panel mt-6 max-w-3xl">
        <div className="panel-head">
          <h2 className="section-title">Hak akses</h2>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kemampuan</th>
                <th>Administrator</th>
                <th>Operator</th>
              </tr>
            </thead>
            <tbody>
              {PERMISSIONS.map(([label, operator]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>Ya</td>
                  <td className={operator ? '' : 'muted'}>{operator ? 'Ya' : 'Tidak'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {(editingUser || isCreating) && (
        <Dialog title={isCreating ? 'Tambah pengguna' : `Ubah ${editingUser?.name}`} onClose={closeForm}>
          <form onSubmit={handleSaveUser}>
            <label className="form-field mt-4">
              Nama
              <input className="input" required value={formData.name} onChange={setField('name')} />
            </label>
            <label className="form-field mt-4">
              Nama pengguna
              <input
                className="input"
                required
                autoComplete="off"
                value={formData.email}
                onChange={setField('email')}
              />
            </label>
            <label className="form-field mt-4">
              Kata sandi
              <input
                type="password"
                className="input"
                autoComplete="new-password"
                required={isCreating}
                value={formData.password}
                onChange={setField('password')}
                placeholder={isCreating ? 'Minimal 8 karakter' : 'Kosongkan bila tidak diubah'}
              />
            </label>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="form-field">
                Peran
                <select className="input" value={formData.role} onChange={setField('role')}>
                  <option value="USER">Operator</option>
                  <option value="ADMIN">Administrator</option>
                </select>
              </label>
              <label className="form-field">
                NRP
                <input className="input" value={formData.nrp} onChange={setField('nrp')} />
              </label>
            </div>
            <label className="form-field mt-4">
              Unit kerja
              <input className="input" value={formData.department} onChange={setField('department')} />
            </label>
            {errorBox}
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={closeForm} disabled={isSaving}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={isSaving}>
                {isSaving ? 'Menyimpan…' : isCreating ? 'Tambah pengguna' : 'Simpan perubahan'}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Hapus akun ${deleteTarget.name}?`}
          confirmLabel={isSaving ? 'Menghapus…' : 'Hapus akun'}
          busy={isSaving}
          onConfirm={confirmDeleteUser}
          onClose={() => setDeleteTarget(null)}
        >
          <p>Orang ini tidak bisa masuk lagi. Data yang pernah diisinya tetap ada.</p>
          {errorBox}
        </ConfirmDialog>
      )}
    </div>
  );
};
