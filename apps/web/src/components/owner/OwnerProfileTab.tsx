import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { PublicUser } from '@koncoku/shared';
import { posRepository } from '../../services/posRepository';
import { useAuthStore } from '../../stores/authStore';
import { isAbortError } from '../../utils/async';
import { formatWibTimestamp } from '../../utils/format';

interface OwnerProfileTabProps {
  initialProfile?: PublicUser | null;
}

export const OwnerProfileTab: React.FC<OwnerProfileTabProps> = ({ initialProfile = null }) => {
  const [profile, setProfile] = useState<PublicUser | null>(initialProfile);
  const [loading, setLoading] = useState(initialProfile === null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [username, setUsername] = useState(initialProfile?.username || '');
  const [name, setName] = useState(initialProfile?.name || '');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadProfile = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await posRepository.getOwnerProfile(signal);
      if (!isMountedRef.current || signal?.aborted) return;
      setProfile(data);
      setUsername(data.username);
      setName(data.name);
      setPassword('');
    } catch (err: unknown) {
      if (!isMountedRef.current || signal?.aborted || isAbortError(err)) return;
      setError((err as Error)?.message || 'Gagal memuat profil owner');
    } finally {
      if (isMountedRef.current && !signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (initialProfile) return;
    const controller = new AbortController();
    void loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile, initialProfile]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;

    const trimmedUsername = username.trim().toLowerCase();
    const trimmedName = name.trim();
    const payload: { username?: string; name?: string; password?: string } = {};

    if (trimmedUsername && trimmedUsername !== profile.username) {
      payload.username = trimmedUsername;
    }
    if (trimmedName && trimmedName !== profile.name) {
      payload.name = trimmedName;
    }
    if (password) {
      payload.password = password;
    }

    if (Object.keys(payload).length === 0) {
      setToast('Tidak ada perubahan untuk disimpan.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const updated = await posRepository.updateOwnerProfile(payload);
      setProfile(updated);
      setUsername(updated.username);
      setName(updated.name);
      setPassword('');
      useAuthStore.setState((s) => ({
        user: s.user
          ? { ...s.user, username: updated.username, name: updated.name }
          : s.user,
      }));
      setToast('Profil Owner berhasil diperbarui.');
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Gagal memperbarui profil owner');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="owner-profile-section" className="max-w-2xl space-y-5">
      {toast && (
        <div
          data-testid="owner-profile-toast"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 shadow-xs"
        >
          ✓ {toast}
        </div>
      )}

      {error && (
        <div
          data-testid="owner-profile-error"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"
        >
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between bg-[#0d4715] px-6 py-4 text-white">
          <div>
            <h2 className="text-base font-black tracking-tight">Profil Owner</h2>
            <p className="text-[11px] text-white/80">
              Informasi dan pengaturan akun Anda yang sedang login.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadProfile()}
            disabled={loading}
            className="rounded-xl border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 disabled:opacity-50"
          >
            {loading ? 'Memuat...' : 'Perbarui'}
          </button>
        </div>

        {loading && !profile ? (
          <div className="p-6 text-center text-xs text-stone-500">Memuat profil owner...</div>
        ) : profile ? (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {/* Read-only Metadata */}
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[#DFCFC0] bg-[#F6F1E7] p-4 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C3D28]">
                  Role Akun
                </div>
                <div className="mt-0.5 font-mono font-black text-[#2B1B12]">{profile.role}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C3D28]">
                  Terdaftar Sejak
                </div>
                <div className="mt-0.5 font-semibold text-[#2B1B12]">
                  {formatWibTimestamp(profile.created_at)}
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="owner-profile-name"
                className="mb-1 block text-xs font-bold uppercase tracking-wider text-stone-700"
              >
                Nama Lengkap *
              </label>
              <input
                id="owner-profile-name"
                data-testid="owner-profile-name-input"
                type="text"
                required
                disabled={saving}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 focus:border-[#0d4715] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="owner-profile-username"
                className="mb-1 block text-xs font-bold uppercase tracking-wider text-stone-700"
              >
                Username *
              </label>
              <input
                id="owner-profile-username"
                data-testid="owner-profile-username-input"
                type="text"
                required
                disabled={saving}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 font-mono text-sm text-stone-900 focus:border-[#0d4715] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="owner-profile-password"
                className="mb-1 block text-xs font-bold uppercase tracking-wider text-stone-700"
              >
                Password Baru (Opsional)
              </label>
              <input
                id="owner-profile-password"
                data-testid="owner-profile-password-input"
                type="password"
                minLength={4}
                disabled={saving}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Kosongkan jika tidak ingin mengganti password"
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 focus:border-[#0d4715] focus:outline-none"
              />
            </div>

            <div className="flex justify-end border-t border-stone-100 pt-3">
              <button
                type="submit"
                data-testid="owner-profile-save-button"
                disabled={saving}
                className="rounded-xl bg-[#0d4715] px-5 py-2.5 text-xs font-bold text-white shadow hover:bg-[#0a3810] disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
};
