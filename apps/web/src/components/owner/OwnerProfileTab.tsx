import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { OwnerPasswordOtpResponse, PublicUser } from '@koncoku/shared';
import { CheckIcon, RefreshIcon } from '../common/Icons';
import { posRepository, type IPosRepository } from '../../services/posRepository';
import { useAuthStore } from '../../stores/authStore';
import { isAbortError } from '../../utils/async';
import { formatWibTimestamp } from '../../utils/format';
import { OwnerPasswordOtpModal } from './OwnerPasswordOtpModal';

interface OwnerProfileTabProps {
  initialProfile?: PublicUser | null;
  repository?: Pick<
    IPosRepository,
    'getOwnerProfile' | 'requestOwnerPasswordOtp' | 'updateOwnerProfile'
  >;
}

interface PendingPasswordUpdate {
  username?: string;
  name?: string;
  password: string;
}

export const OwnerProfileTab: React.FC<OwnerProfileTabProps> = ({
  initialProfile = null,
  repository = posRepository,
}) => {
  const [profile, setProfile] = useState<PublicUser | null>(initialProfile);
  const [loading, setLoading] = useState(initialProfile === null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [username, setUsername] = useState(initialProfile?.username || '');
  const [name, setName] = useState(initialProfile?.name || '');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);

  // Telegram 6-digit OTP security gate state for password changes
  const [pendingOtpRequest, setPendingOtpRequest] = useState<OwnerPasswordOtpResponse | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<PendingPasswordUpdate | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isOtpLockedOut, setIsOtpLockedOut] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadProfile = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const data = await repository.getOwnerProfile(signal);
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
    },
    [repository]
  );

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

  const applyProfileSuccess = (updated: PublicUser, successMsg: string) => {
    setProfile(updated);
    setUsername(updated.username);
    setName(updated.name);
    setPassword('');
    useAuthStore.setState((s) => ({
      user: s.user
        ? { ...s.user, username: updated.username, name: updated.name }
        : s.user,
    }));
    setToast(successMsg);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;

    const trimmedUsername = username.trim().toLowerCase();
    const trimmedName = name.trim();
    const basePayload: { username?: string; name?: string } = {};

    if (trimmedUsername && trimmedUsername !== profile.username) {
      basePayload.username = trimmedUsername;
    }
    if (trimmedName && trimmedName !== profile.name) {
      basePayload.name = trimmedName;
    }

    if (!password && Object.keys(basePayload).length === 0) {
      setToast('Tidak ada perubahan untuk disimpan.');
      return;
    }

    if (password && password.length < 4) {
      setError('Password minimal 4 karakter');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      if (password) {
        const otpSession = await repository.requestOwnerPasswordOtp();
        if (!isMountedRef.current) return;
        setPendingUpdate({ ...basePayload, password });
        setPendingOtpRequest(otpSession);
        setOtpError(null);
        setIsOtpLockedOut(false);
      } else {
        const updated = await repository.updateOwnerProfile(basePayload);
        if (!isMountedRef.current) return;
        applyProfileSuccess(updated, 'Profil Owner berhasil diperbarui.');
      }
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      setError((err as Error)?.message || 'Gagal memperbarui profil owner');
    } finally {
      if (isMountedRef.current) {
        setSaving(false);
      }
    }
  };

  const handleResendOtp = async () => {
    if (isResendingOtp || isVerifyingOtp) return;
    setIsResendingOtp(true);
    setOtpError(null);
    try {
      const otpSession = await repository.requestOwnerPasswordOtp();
      if (!isMountedRef.current) return;
      setPendingOtpRequest(otpSession);
      setIsOtpLockedOut(false);
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      setOtpError((err as Error)?.message || 'Gagal mengirim ulang kode OTP ke Telegram');
    } finally {
      if (isMountedRef.current) {
        setIsResendingOtp(false);
      }
    }
  };

  const handleVerifyAndSave = async (otpCode: string) => {
    if (!pendingOtpRequest || !pendingUpdate || isVerifyingOtp) return;
    setIsVerifyingOtp(true);
    setOtpError(null);
    try {
      const updated = await repository.updateOwnerProfile({
        ...pendingUpdate,
        otp_request_id: pendingOtpRequest.otpRequestId,
        otp_code: otpCode,
      });
      if (!isMountedRef.current) return;
      setPendingOtpRequest(null);
      setPendingUpdate(null);
      setIsOtpLockedOut(false);
      applyProfileSuccess(updated, 'Profil & Password Owner berhasil diperbarui.');
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      const msg = (err as Error)?.message || 'Kode OTP tidak sesuai';
      setOtpError(msg);
      if (
        msg.toLowerCase().includes('terlalu banyak percobaan') ||
        msg.toLowerCase().includes('kedaluwarsa') ||
        msg.toLowerCase().includes('sudah pernah digunakan')
      ) {
        setIsOtpLockedOut(true);
      }
    } finally {
      if (isMountedRef.current) {
        setIsVerifyingOtp(false);
      }
    }
  };

  return (
    <div data-testid="owner-profile-section" className="max-w-2xl space-y-5">
      {toast && (
        <div
          data-testid="owner-profile-toast"
          className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 shadow-xs"
        >
          <CheckIcon className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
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

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-card">
        <div className="flex items-center justify-between border-b border-stone-200 bg-[#FDFBF7] px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Profil Owner</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Informasi dan pengaturan akun yang sedang aktif
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadProfile()}
            disabled={loading}
            title="Perbarui profil"
            aria-label="Perbarui profil"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-[0.98] transition-[background-color,color,transform] duration-150 ease-unslop disabled:opacity-50"
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {loading && !profile ? (
          <div className="p-6 space-y-4" aria-hidden="true">
            <div className="h-14 w-full rounded-xl bg-stone-200/70" />
            <div className="h-10 w-full rounded-lg bg-stone-200/70" />
            <div className="h-10 w-full rounded-lg bg-stone-200/70" />
          </div>
        ) : profile ? (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {/* Read-only Metadata */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 bg-[#FAF8F4] p-4 text-xs">
              <div>
                <div className="text-xs font-medium text-stone-500">Role Akun</div>
                <div className="mt-1 font-mono font-semibold text-stone-900">{profile.role}</div>
              </div>
              <div>
                <div className="text-xs font-medium text-stone-500">Terdaftar Sejak</div>
                <div className="mt-1 font-mono font-medium text-stone-900">
                  {formatWibTimestamp(profile.created_at)}
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="owner-profile-name"
                className="mb-1.5 block text-xs font-medium text-stone-700"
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
                className="h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900"
              />
            </div>

            <div>
              <label
                htmlFor="owner-profile-username"
                className="mb-1.5 block text-xs font-medium text-stone-700"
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
                className="h-10 w-full rounded-lg border border-stone-300 bg-white px-3 font-mono text-sm text-stone-900"
              />
            </div>

            <div>
              <label
                htmlFor="owner-profile-password"
                className="mb-1.5 block text-xs font-medium text-stone-700"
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
                className="h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400"
              />
              <p className="mt-1.5 text-[11px] text-amber-800">
                Keamanan ekstra: Mengganti password akan mengirim kode OTP 6 digit ke Telegram Owner untuk verifikasi.
              </p>
            </div>

            <div className="flex justify-end border-t border-stone-200/80 pt-4">
              <button
                type="submit"
                data-testid="owner-profile-save-button"
                disabled={saving}
                className="h-10 rounded-lg bg-[#0d4715] px-5 text-xs font-medium text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop disabled:opacity-50"
              >
                {saving
                  ? password
                    ? 'Mengirim OTP Telegram...'
                    : 'Menyimpan...'
                  : password
                    ? 'Kirim OTP & Simpan Perubahan'
                    : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        ) : null}
      </div>

      {pendingOtpRequest && (
        <OwnerPasswordOtpModal
          isOpen={true}
          otpRequestId={pendingOtpRequest.otpRequestId}
          expiresAt={pendingOtpRequest.expiresAt}
          isSubmitting={isVerifyingOtp}
          isResending={isResendingOtp}
          error={otpError}
          isLockedOut={isOtpLockedOut}
          onClose={() => {
            setPendingOtpRequest(null);
            setPendingUpdate(null);
            setOtpError(null);
            setIsOtpLockedOut(false);
          }}
          onResendOtp={() => void handleResendOtp()}
          onVerifyAndSave={(code) => void handleVerifyAndSave(code)}
        />
      )}
    </div>
  );
};
