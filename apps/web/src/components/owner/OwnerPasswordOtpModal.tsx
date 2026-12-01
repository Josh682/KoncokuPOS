import React, { useEffect, useRef, useState } from 'react';
import { computeRemainingSeconds } from '../../utils/async';
import { XIcon } from '../common/Icons';

export interface OwnerPasswordOtpModalProps {
  isOpen: boolean;
  otpRequestId: string;
  expiresAt: number;
  isSubmitting: boolean;
  isResending: boolean;
  error: string | null;
  isLockedOut?: boolean;
  onClose: () => void;
  onResendOtp: () => void;
  onVerifyAndSave: (otpCode: string) => void;
}

export const OwnerPasswordOtpModal: React.FC<OwnerPasswordOtpModalProps> = ({
  isOpen,
  otpRequestId,
  expiresAt,
  isSubmitting,
  isResending,
  error,
  isLockedOut = false,
  onClose,
  onResendOtp,
  onVerifyAndSave,
}) => {
  const [otpCode, setOtpCode] = useState('');
  const [secondsRemaining, setSecondsRemaining] = useState(() =>
    computeRemainingSeconds(expiresAt)
  );
  const [isExpired, setIsExpired] = useState(() => computeRemainingSeconds(expiresAt) <= 0);
  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setOtpCode('');
  }, [otpRequestId]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const tick = () => {
      const remaining = computeRemainingSeconds(expiresAt);
      setSecondsRemaining(remaining);
      if (remaining <= 0) {
        setIsExpired(true);
        if (timerIntervalRef.current) {
          clearInterval(timerIntervalRef.current);
          timerIntervalRef.current = null;
        }
        return false;
      }
      setIsExpired(false);
      return true;
    };

    if (!tick()) {
      return undefined;
    }

    timerIntervalRef.current = setInterval(() => {
      tick();
    }, 1000);

    return () => {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    };
  }, [isOpen, expiresAt]);

  if (!isOpen) return null;

  const busy = isSubmitting || isResending;
  const canSubmit = !busy && !isExpired && !isLockedOut && /^\d{6}$/.test(otpCode);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onVerifyAndSave(otpCode);
  };

  return (
    <div
      data-testid="owner-password-otp-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm overflow-y-auto"
    >
      <div className="my-auto w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-100 pb-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              Keamanan Akun Owner
            </span>
            <h3 className="text-base font-black text-stone-900">
              Verifikasi OTP Ganti Password
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="owner-password-otp-countdown"
              className="rounded-lg bg-stone-100 px-2.5 py-1 font-mono text-xs font-bold text-stone-700 tabular-nums"
            >
              {Math.floor(secondsRemaining / 60)}:
              {(secondsRemaining % 60).toString().padStart(2, '0')}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Tutup verifikasi OTP"
              className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-40"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-stone-600">
          Kode verifikasi <strong>6 digit angka</strong> telah dikirim melalui{' '}
          <strong>Telegram Owner</strong>. Masukkan kode tersebut untuk menyimpan password baru.
        </p>

        {isExpired && (
          <div
            data-testid="owner-password-otp-expired-alert"
            className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-800"
          >
            Batas waktu 5 menit telah habis. Silakan kirim ulang kode OTP baru.
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
            <label
              htmlFor="owner-password-otp-input"
              className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-stone-700"
            >
              Kode OTP 6 Digit (Telegram):
            </label>
            <input
              id="owner-password-otp-input"
              data-testid="owner-password-otp-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              disabled={busy || isExpired || isLockedOut}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
              placeholder="Contoh: 482910"
              className="h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-center font-mono text-base font-bold tracking-[0.3em] text-stone-900 focus:border-[#0d4715] focus:outline-none disabled:bg-stone-100"
            />
          </div>

          {error && (
            <p
              data-testid="owner-password-otp-error"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
            >
              {error}
            </p>
          )}

          <div className="flex flex-col gap-2">
            <button
              type="submit"
              data-testid="owner-password-verify-otp-button"
              disabled={!canSubmit}
              className="h-10 w-full rounded-xl bg-[#0d4715] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.99] transition-all disabled:opacity-40"
            >
              {isSubmitting ? 'Memverifikasi & Menyimpan...' : 'Verifikasi & Simpan Password'}
            </button>

            <button
              type="button"
              data-testid="owner-password-resend-otp-button"
              disabled={busy}
              onClick={onResendOtp}
              className="h-9 w-full rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {isResending ? 'Mengirim Ulang OTP...' : 'Kirim Ulang Kode OTP'}
            </button>

            <button
              type="button"
              data-testid="owner-password-cancel-otp-button"
              disabled={busy}
              onClick={onClose}
              className="h-9 w-full rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              Batal
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
