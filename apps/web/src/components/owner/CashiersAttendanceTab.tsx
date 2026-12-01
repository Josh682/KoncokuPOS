import React, { useEffect, useId, useRef, useState } from 'react';
import { PlusIcon, XIcon } from '../common/Icons';
import { TableSkeletonRows } from '../common/Skeleton';
import {
  AdminCreateUserSchema,
  AdminUpdateUserSchema,
  type AttendanceLogEntity,
  type PublicUser,
} from '@koncoku/shared';
import { posRepository, type IPosRepository } from '../../services/posRepository';
import {
  dateStrToWibEndMs,
  dateStrToWibStartMs,
  formatWibTimestamp,
  todayWibDateStr,
} from '../../utils/format';
import { useModalDialog } from './useModalDialog';

export interface CashiersAttendanceTabProps {
  users: PublicUser[];
  attendanceLogs: AttendanceLogEntity[];
  isLoading: boolean;
  onRefreshUsers: () => Promise<void> | void;
  onFilterAttendance: (params: {
    from?: number;
    to?: number;
    user_id?: string;
  }) => Promise<void> | void;
  repository?: Pick<
    IPosRepository,
    'createCashierUser' | 'updateCashierUser' | 'deleteCashierUser'
  >;
}

interface CashierModalProps {
  isOpen: boolean;
  editingUser: PublicUser | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
  repository: Pick<IPosRepository, 'createCashierUser' | 'updateCashierUser'>;
}

export const CashierModal: React.FC<CashierModalProps> = ({
  isOpen,
  editingUser,
  onClose,
  onSaved,
  repository,
}) => {
  const titleId = useId();
  const usernameId = useId();
  const usernameHintId = useId();
  const nameId = useId();
  const passwordId = useId();
  const passwordHintId = useId();

  const [username, setUsername] = useState(editingUser?.username ?? '');
  const [name, setName] = useState(editingUser?.name ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const { dialogProps, requestClose } = useModalDialog(isOpen, onClose, isSubmitting);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const normalizedUsername = username.trim().toLowerCase();
    const trimmedName = name.trim();

    if (editingUser) {
      const payload: { username?: string; name?: string; password?: string } = {};
      if (normalizedUsername !== editingUser.username) payload.username = normalizedUsername;
      if (trimmedName !== editingUser.name) payload.name = trimmedName;
      if (password.length > 0) payload.password = password;

      if (Object.keys(payload).length === 0) {
        onClose();
        return;
      }

      const parsed = AdminUpdateUserSchema.safeParse(payload);
      if (!parsed.success) {
        setFormError(parsed.error.errors[0]?.message || 'Data kasir tidak valid');
        return;
      }

      setIsSubmitting(true);
      try {
        await repository.updateCashierUser(editingUser.id, parsed.data);
        await onSaved(`Akun kasir "${trimmedName}" berhasil diperbarui.`);
        onClose();
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Gagal memperbarui akun kasir');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const parsed = AdminCreateUserSchema.safeParse({
      username: normalizedUsername,
      name: trimmedName,
      password,
    });
    if (!parsed.success) {
      setFormError(parsed.error.errors[0]?.message || 'Data akun kasir tidak valid');
      return;
    }

    setIsSubmitting(true);
    try {
      await repository.createCashierUser(parsed.data);
      await onSaved(`Akun kasir baru "@${parsed.data.username}" berhasil dibuat.`);
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal membuat akun kasir');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <dialog
      {...dialogProps}
      aria-labelledby={titleId}
      data-testid="cashier-form-dialog"
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-stone-200 bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm open:flex open:flex-col max-h-[90dvh] overflow-hidden"
    >
      <div className="flex max-h-[90dvh] flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-6 py-4">
          <h2 id={titleId} className="text-base font-semibold text-stone-900">
            {editingUser ? 'Edit Akun Kasir' : 'Tambah Akun Kasir Baru'}
          </h2>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Tutup modal akun kasir"
            className="rounded-xl border border-stone-200 bg-white px-2.5 py-1 text-xs font-bold text-stone-600 hover:bg-stone-100"
          >
            <XIcon className="h-3.5 w-3.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-6 text-xs">
          <div>
            <label htmlFor={nameId} className="block font-bold text-stone-700 uppercase">
              Nama Lengkap Kasir *
            </label>
            <input
              id={nameId}
              data-testid="cashier-name-input"
              type="text"
              required
              maxLength={100}
              placeholder="Contoh: Bima Barista"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 font-medium text-stone-900"
            />
          </div>

          <div>
            <label htmlFor={usernameId} className="block font-bold text-stone-700 uppercase">
              Username Login *
            </label>
            <input
              id={usernameId}
              data-testid="cashier-username-input"
              type="text"
              required
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={usernameHintId}
              placeholder="bima.shift1"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 font-mono font-medium text-stone-900"
            />
            <span id={usernameHintId} className="mt-0.5 block text-[11px] text-stone-500">
              3–50 karakter huruf kecil, angka, titik, atau underscore.
            </span>
          </div>

          <div>
            <label htmlFor={passwordId} className="block font-bold text-stone-700 uppercase">
              {editingUser
                ? 'Password Baru (4 Digit Angka — Opsional)'
                : 'Password Kasir (4 Digit Angka) *'}
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id={passwordId}
                data-testid="cashier-password-input"
                type={showPassword ? 'text' : 'password'}
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required={!editingUser}
                autoComplete="new-password"
                aria-describedby={passwordHintId}
                placeholder="••••"
                value={password}
                onChange={(e) => setPassword(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="block w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-base font-bold tracking-widest text-stone-900"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="shrink-0 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 font-bold text-stone-700 hover:bg-stone-100"
              >
                {showPassword ? 'Tutup' : 'Lihat'}
              </button>
            </div>
            <span id={passwordHintId} className="mt-0.5 block text-[11px] text-stone-500">
              Tepat 4 digit angka (contoh: 0421). Kosongkan saat edit jika tidak mengganti PIN.
            </span>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-3 font-semibold text-red-700"
            >
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-stone-100 pt-4">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="rounded-xl border border-stone-200 px-4 py-2 font-bold text-stone-600 hover:bg-stone-50"
            >
              Batal
            </button>
            <button
              type="submit"
              data-testid="save-cashier-button"
              disabled={isSubmitting}
              className="rounded-xl bg-amber-600 px-5 py-2 font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Kasir'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
};

export const CashiersAttendanceTab: React.FC<CashiersAttendanceTabProps> = ({
  users,
  attendanceLogs,
  isLoading,
  onRefreshUsers,
  onFilterAttendance,
  repository = posRepository,
}) => {
  const usersTitleId = useId();
  const attendanceTitleId = useId();

  const [modalKey, setModalKey] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<PublicUser | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyUserIds, setBusyUserIds] = useState<Record<string, boolean>>({});
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [attFromDate, setAttFromDate] = useState<string>(() =>
    todayWibDateStr(Date.now() - 6 * 24 * 60 * 60 * 1000)
  );
  const [attToDate, setAttToDate] = useState<string>(() => todayWibDateStr());
  const [attUserId, setAttUserId] = useState<string>('');

  const handleToggleUserActive = async (u: PublicUser) => {
    if (busyUserIds[u.id]) return;
    setBusyUserIds((prev) => ({ ...prev, [u.id]: true }));
    setErrorMsg(null);
    setNotice(null);
    try {
      const next = u.is_active === 1 ? 0 : 1;
      await repository.updateCashierUser(u.id, { is_active: next });
      if (!isMountedRef.current) return;
      setNotice(`Akun kasir "${u.name}" ${next === 1 ? 'diaktifkan kembali' : 'dinonaktifkan'}.`);
      await onRefreshUsers();
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status kasir');
    } finally {
      if (isMountedRef.current) {
        setBusyUserIds((prev) => {
          const nextState = { ...prev };
          delete nextState[u.id];
          return nextState;
        });
      }
    }
  };

  const handleDeleteUser = async (u: PublicUser) => {
    if (busyUserIds[u.id]) return;
    setBusyUserIds((prev) => ({ ...prev, [u.id]: true }));
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await repository.deleteCashierUser(u.id);
      if (!isMountedRef.current) return;
      if (res.deactivated) {
        setNotice(
          `Akun "@${u.username}" dinonaktifkan (soft-delete) karena memiliki histori transaksi/absensi.`
        );
      } else {
        setNotice(`Akun "@${u.username}" dihapus permanen.`);
      }
      await onRefreshUsers();
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus akun kasir');
    } finally {
      if (isMountedRef.current) {
        setBusyUserIds((prev) => {
          const nextState = { ...prev };
          delete nextState[u.id];
          return nextState;
        });
      }
    }
  };

  const applyAttendanceFilter = () => {
    void onFilterAttendance({
      from: dateStrToWibStartMs(attFromDate),
      to: dateStrToWibEndMs(attToDate),
      user_id: attUserId || undefined,
    });
  };

  return (
    <div className="space-y-6 unslop-enter" data-testid="owner-cashiers-section">
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#0d4715]"
        >
          {notice}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Panel 1: CRUD Akun Kasir */}
        <section className="xl:col-span-6 rounded-2xl border border-stone-200 bg-white shadow-card overflow-hidden owner-panel-containment">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-[#FDFBF7] px-5 py-4">
            <div>
              <h2
                id={usersTitleId}
                className="text-sm font-semibold text-stone-900"
              >
                Manajemen Akun Kasir
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Tambah, ubah PIN 4-digit, atau nonaktifkan akun kasir.
              </p>
            </div>
            <button
              type="button"
              data-testid="add-cashier-button"
              onClick={() => {
                setEditingUser(null);
                setModalKey((k) => k + 1);
                setIsModalOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0d4715] px-3.5 text-xs font-medium text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
            >
              <PlusIcon className="h-4 w-4 shrink-0" />
              <span>Tambah Kasir</span>
            </button>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={usersTitleId}
            className="overflow-x-auto max-h-[460px]"
          >
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[#FAF8F4] border-b border-stone-200">
                <tr className="font-medium text-stone-600">
                  <th scope="col" className="py-3 px-4 font-medium bg-[#FAF8F4]">Nama &amp; Username</th>
                  <th scope="col" className="py-3 px-4 font-medium bg-[#FAF8F4] text-center">Status</th>
                  <th scope="col" className="py-3 px-4 font-medium bg-[#FAF8F4]">Login Terakhir</th>
                  <th scope="col" className="py-3 px-4 font-medium bg-[#FAF8F4] text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200/60">
                {isLoading && users.length === 0 ? (
                  <TableSkeletonRows rows={4} columns={4} />
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-stone-500">
                      Belum ada akun kasir terdaftar.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-stone-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-stone-900">{u.name}</div>
                        <div className="font-mono text-[11px] text-stone-600">@{u.username}</div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            u.is_active === 1
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-stone-100 text-stone-500'
                          }`}
                        >
                          {u.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-stone-600">
                        {u.last_login_at ? formatWibTimestamp(u.last_login_at) : 'Belum pernah'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(busyUserIds[u.id])}
                            onClick={() => {
                              setEditingUser(u);
                              setModalKey((k) => k + 1);
                              setIsModalOpen(true);
                            }}
                            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyUserIds[u.id])}
                            onClick={() => void handleToggleUserActive(u)}
                            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                          >
                            {busyUserIds[u.id]
                              ? '...'
                              : u.is_active === 1
                                ? 'Nonaktifkan'
                                : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyUserIds[u.id])}
                            onClick={() => void handleDeleteUser(u)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Panel 2: Laporan Absensi Login Kasir */}
        <section className="xl:col-span-6 rounded-2xl border border-stone-200 bg-white shadow-card overflow-hidden owner-panel-containment">
          <div className="border-b border-stone-200 bg-[#FDFBF7] px-5 py-4 space-y-3">
            <div>
              <h2
                id={attendanceTitleId}
                className="text-sm font-semibold text-stone-900"
              >
                Laporan Absensi Login &amp; Logout Kasir
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Tercatat otomatis di server setiap kali akun kasir login dan logout.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                aria-label="Tanggal awal absensi"
                value={attFromDate}
                onChange={(e) => setAttFromDate(e.target.value)}
                className="h-9 rounded-lg border border-stone-300 bg-white px-2.5 font-mono text-stone-800"
              />
              <span className="text-stone-400">s/d</span>
              <input
                type="date"
                aria-label="Tanggal akhir absensi"
                value={attToDate}
                onChange={(e) => setAttToDate(e.target.value)}
                className="h-9 rounded-lg border border-stone-300 bg-white px-2.5 font-mono text-stone-800"
              />
              <select
                aria-label="Filter nama kasir"
                value={attUserId}
                onChange={(e) => setAttUserId(e.target.value)}
                className="h-9 rounded-lg border border-stone-300 bg-white px-2.5 font-medium text-stone-800"
              >
                <option value="">Semua Kasir</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} (@{u.username})
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="filter-attendance-button"
                onClick={applyAttendanceFilter}
                className="h-9 rounded-lg bg-stone-900 px-3.5 font-medium text-white hover:bg-stone-800 active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
              >
                Filter
              </button>
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={attendanceTitleId}
            className="overflow-x-auto max-h-[420px]"
          >
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-stone-50 border-b border-stone-200">
                <tr className="font-bold text-stone-600 uppercase">
                  <th scope="col" className="py-3 px-4 bg-stone-50">Waktu Login (WIB)</th>
                  <th scope="col" className="py-3 px-4 bg-stone-50">Waktu Logout (WIB)</th>
                  <th scope="col" className="py-3 px-4 bg-stone-50">Nama Kasir</th>
                  <th scope="col" className="py-3 px-4 bg-stone-50">Username</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {attendanceLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-stone-500">
                      Belum ada catatan absensi kasir pada rentang tanggal ini.
                    </td>
                  </tr>
                ) : (
                  attendanceLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-stone-50/70">
                      <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-stone-800">
                        {formatWibTimestamp(log.login_at)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-stone-800">
                        {log.logout_at ? (
                          formatWibTimestamp(log.logout_at)
                        ) : (
                          <span className="inline-block rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-sans text-[10px] font-bold text-emerald-800">
                            Belum Logout
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-stone-900">{log.name_snapshot}</td>
                      <td className="py-2.5 px-4 font-mono text-stone-600">
                        @{log.username_snapshot}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {isModalOpen && (
        <CashierModal
          key={modalKey}
          isOpen={isModalOpen}
          editingUser={editingUser}
          onClose={() => setIsModalOpen(false)}
          onSaved={async (msg) => {
            setNotice(msg);
            await onRefreshUsers();
          }}
          repository={repository}
        />
      )}
    </div>
  );
};
