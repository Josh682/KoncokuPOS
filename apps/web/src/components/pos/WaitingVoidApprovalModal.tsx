import React, { useState, useEffect, useRef, useCallback } from 'react';
import { posRepository } from '../../services/posRepository';
import { computeRemainingSeconds, isAbortError } from '../../utils/async';
import { CheckIcon, HourglassIcon } from '../common/Icons';

interface WaitingVoidApprovalModalProps {
  voidRequestId: string;
  invoiceNumber: string;
  expiresAt: number;
  onClose: () => void;
  onVoidCompleted: () => void;
  onExpired?: () => void;
  onRetryVoid?: () => void;
}

export const WaitingVoidApprovalModal: React.FC<WaitingVoidApprovalModalProps> = ({
  voidRequestId,
  invoiceNumber,
  expiresAt,
  onClose,
  onVoidCompleted,
  onExpired,
  onRetryVoid,
}) => {
  const [otpCode, setOtpCode] = useState<string>('');
  const [isVerifyingOtp, setIsVerifyingOtp] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isExpired, setIsExpired] = useState<boolean>(() => computeRemainingSeconds(expiresAt) <= 0);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(() =>
    computeRemainingSeconds(expiresAt)
  );

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const completionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const hasCompletedRef = useRef<boolean>(false);
  const hasNotifiedExpiredRef = useRef<boolean>(false);
  const isPollingInFlightRef = useRef<boolean>(false);
  const onVoidCompletedRef = useRef(onVoidCompleted);
  onVoidCompletedRef.current = onVoidCompleted;
  const onExpiredRef = useRef(onExpired);
  onExpiredRef.current = onExpired;

  const stopAllTimersAndPolling = useCallback(() => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    if (pollAbortRef.current) {
      pollAbortRef.current.abort();
      pollAbortRef.current = null;
    }
  }, []);

  const finishVoidApproval = useCallback(async () => {
    if (hasCompletedRef.current || !isMountedRef.current) return;
    hasCompletedRef.current = true;
    stopAllTimersAndPolling();
    setStatusMessage('Struk Dibatalkan atas Persetujuan Owner');

    try {
      await posRepository.syncCatalog();
    } catch {
      // Catalog will re-sync cleanly on next refresh even if immediate sync fails
    }

    if (!isMountedRef.current) return;
    completionTimeoutRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        onVoidCompletedRef.current();
      }
    }, 1000);
  }, [stopAllTimersAndPolling]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopAllTimersAndPolling();
      if (completionTimeoutRef.current) {
        clearTimeout(completionTimeoutRef.current);
        completionTimeoutRef.current = null;
      }
    };
  }, [stopAllTimersAndPolling]);

  const handleVoidExpired = useCallback(async (syncBackend: boolean) => {
    if (hasCompletedRef.current || !isMountedRef.current) return;
    setIsExpired(true);
    stopAllTimersAndPolling();

    if (syncBackend && !hasNotifiedExpiredRef.current) {
      hasNotifiedExpiredRef.current = true;
      try {
        await posRepository.pollVoidStatus(voidRequestId);
      } catch {
        // Backend will also lazily expire on next transaction list fetch
      }
      if (isMountedRef.current) {
        onExpiredRef.current?.();
      }
    } else if (!hasNotifiedExpiredRef.current) {
      hasNotifiedExpiredRef.current = true;
      onExpiredRef.current?.();
    }
  }, [stopAllTimersAndPolling, voidRequestId]);

  // 1. Countdown Timer (stops interval once 0 or approved)
  useEffect(() => {
    const tick = () => {
      const remaining = computeRemainingSeconds(expiresAt);
      setSecondsRemaining(remaining);
      if (remaining <= 0) {
        void handleVoidExpired(true);
        return false;
      }
      return true;
    };

    if (!tick()) return;

    timerIntervalRef.current = setInterval(() => {
      if (!isMountedRef.current || hasCompletedRef.current) {
        if (timerIntervalRef.current) {
          clearInterval(timerIntervalRef.current);
          timerIntervalRef.current = null;
        }
        return;
      }
      tick();
    }, 1000);

    return () => {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    };
  }, [expiresAt, handleVoidExpired]);

  // 2. Lightweight Polling Every 3 Seconds (guarded against overlap & cleaned up on approval/expiry/unmount)
  useEffect(() => {
    if (isExpired || hasCompletedRef.current) return;

    const checkStatus = async () => {
      if (!isMountedRef.current || hasCompletedRef.current || isPollingInFlightRef.current) {
        return;
      }
      isPollingInFlightRef.current = true;
      const controller = new AbortController();
      pollAbortRef.current = controller;
      try {
        const res = await posRepository.pollVoidStatus(voidRequestId, controller.signal);
        if (!isMountedRef.current || controller.signal.aborted) return;

        if (res.status === 'APPROVED') {
          await finishVoidApproval();
        } else if (res.status === 'EXPIRED') {
          await handleVoidExpired(false);
        }
      } catch (err) {
        if (!isAbortError(err)) {
          console.warn('Poll void status check notice:', err);
        }
      } finally {
        isPollingInFlightRef.current = false;
        if (pollAbortRef.current === controller) {
          pollAbortRef.current = null;
        }
      }
    };

    pollIntervalRef.current = setInterval(() => {
      void checkStatus();
    }, 3000);

    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
      if (pollAbortRef.current) {
        pollAbortRef.current.abort();
        pollAbortRef.current = null;
      }
    };
  }, [voidRequestId, isExpired, finishVoidApproval, handleVoidExpired]);

  // 3. Manual OTP verification by cashier
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifyingOtp || hasCompletedRef.current) return;
    if (!/^\d{6}$/.test(otpCode)) {
      setError('Kode OTP harus 6 digit angka');
      return;
    }

    setIsVerifyingOtp(true);
    setError(null);

    try {
      await posRepository.verifyVoidOtp(voidRequestId, otpCode);
      if (isMountedRef.current) {
        await finishVoidApproval();
      }
    } catch (err) {
      if (isMountedRef.current) {
        setError((err as Error)?.message || 'Kode OTP tidak sesuai');
      }
    } finally {
      if (isMountedRef.current) {
        setIsVerifyingOtp(false);
      }
    }
  };

  return (
    <div
      data-testid="waiting-void-approval-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 duration-150 my-auto text-center">
        {/* Success toast if approved */}
        {statusMessage ? (
          <div
            data-testid="void-success-banner"
            className="rounded-xl bg-emerald-50 p-6 border border-emerald-300 text-center animate-in zoom-in-95"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white mb-3">
              <CheckIcon className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-emerald-900">
              {statusMessage}
            </h3>
            <p className="mt-1 text-xs text-emerald-700">
              Stok inventori telah dikembalikan ke katalog kasir.
            </p>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="flex items-center justify-between border-b border-stone-100 pb-3 text-left">
              <div>
                <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                  Menunggu Persetujuan Owner
                </span>
                <h2 className="text-base font-semibold text-stone-900 font-mono">
                  {invoiceNumber}
                </h2>
              </div>

              {/* Countdown badge */}
              <div
                data-testid="cashier-void-countdown"
                className="rounded-lg bg-stone-100 px-2.5 py-1 font-mono text-xs font-bold text-stone-700"
              >
                {Math.floor(secondsRemaining / 60)}:
                {(secondsRemaining % 60).toString().padStart(2, '0')}
              </div>
            </div>

            {/* Spinner / Expired Indicator and Instructions */}
            <div className="my-5 flex flex-col items-center justify-center">
              {isExpired ? (
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-800 mb-3">
                  <HourglassIcon className="h-5 w-5" />
                </div>
              ) : (
                <div className="h-10 w-10 animate-spin rounded-full border-4 border-amber-500 border-t-transparent mb-3" />
              )}
              <p className="text-xs font-bold text-stone-900">
                {isExpired
                  ? 'Permohonan void telah kedaluwarsa.'
                  : 'Permohonan telah dikirim ke WhatsApp / Telegram Owner.'}
              </p>
              <p className="mt-1 text-[11px] text-stone-600 max-w-xs">
                {isExpired
                  ? 'Status transaksi dikembalikan seperti semula. Anda dapat mengajukan permohonan void ulang.'
                  : 'Owner dapat menyetujui langsung melalui tombol di ponsel mereka, atau mendiktekan kode OTP di bawah ini.'}
              </p>
            </div>

            {/* Expired alert */}
            {isExpired && (
              <div
                data-testid="cashier-void-expired-alert"
                className="mb-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 border border-amber-300 font-semibold"
              >
                Batas waktu 5 menit telah habis. Permohonan void kedaluwarsa.
              </div>
            )}

            {/* Manual OTP Entry Form */}
            {!isExpired && (
              <form
                onSubmit={handleVerifyOtp}
                className="rounded-xl bg-stone-50 p-4 border border-stone-200 text-left"
              >
                <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-700 mb-1">
                  Masukkan 6-Digit OTP (Jalur Dikte Owner):
                </label>

                <div className="flex gap-2">
                  <input
                    type="text"
                    data-testid="void-otp-input"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '');
                      setOtpCode(digits);
                    }}
                    placeholder="Contoh: 482910"
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-center font-mono text-sm font-bold tracking-widest text-stone-900 focus:border-stone-900 focus:outline-none"
                  />

                  <button
                    type="submit"
                    data-testid="verify-otp-button"
                    disabled={isVerifyingOtp || otpCode.length !== 6}
                    className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-stone-800 active:scale-95 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop disabled:opacity-40"
                  >
                    {isVerifyingOtp ? '...' : 'Verifikasi'}
                  </button>
                </div>

                {error && (
                  <p
                    data-testid="void-otp-error"
                    className="mt-2 text-[11px] font-semibold text-red-600"
                  >
                    {error}
                  </p>
                )}
              </form>
            )}

            {/* Close / Retry Void Buttons */}
            <div className="mt-4 flex flex-col gap-2">
              {isExpired && onRetryVoid && (
                <button
                  type="button"
                  data-testid="retry-void-button"
                  onClick={onRetryVoid}
                  className="w-full rounded-xl bg-rose-600 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700 active:scale-95 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
                >
                  Ajukan Void Ulang
                </button>
              )}
              <button
                type="button"
                data-testid="cancel-waiting-void-button"
                onClick={onClose}
                className="w-full rounded-xl border border-stone-300 bg-white py-2 text-xs font-bold text-stone-700 hover:bg-stone-50"
              >
                Tutup Jendela
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
