import React, { useState, useEffect, useRef } from 'react';
import type { VoidApproveInfoResponse } from '@koncoku/shared';
import { posRepository } from '../services/posRepository';
import { CheckIcon } from '../components/common/Icons';
import {
  computeRemainingSeconds,
  isAbortError,
  resolveVoidApprovalToken,
} from '../utils/async';
import { formatRupiah } from '../utils/format';
import { BrandLogo } from '../components/common/BrandLogo';

interface OwnerVoidApprovePageProps {
  token?: string;
  initialInfo?: VoidApproveInfoResponse | null;
}

export const OwnerVoidApprovePage: React.FC<OwnerVoidApprovePageProps> = ({
  token: propToken,
  initialInfo = null,
}) => {
  const [token, setToken] = useState<string>(() => resolveVoidApprovalToken(propToken));
  const [info, setInfo] = useState<VoidApproveInfoResponse | null>(initialInfo);
  const [loading, setLoading] = useState(() => initialInfo === null && Boolean(resolveVoidApprovalToken(propToken)));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    resolveVoidApprovalToken(propToken) ? null : 'Token persetujuan tidak ditemukan pada tautan'
  );
  const [isApproved, setIsApproved] = useState(initialInfo?.status === 'APPROVED');
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(() => {
    if (!initialInfo) return null;
    return computeRemainingSeconds(initialInfo.expires_at);
  });
  const consumedInitialInfoRef = useRef(Boolean(initialInfo));

  // Sync token when propToken changes dynamically
  useEffect(() => {
    const resolved = resolveVoidApprovalToken(propToken);
    setToken((prev) => (prev === resolved ? prev : resolved));
  }, [propToken]);

  // Load preview data from GET /api/void/approve-info (Anti-Prefetch safe!)
  useEffect(() => {
    if (!token) {
      setError('Token persetujuan tidak ditemukan pada tautan');
      setLoading(false);
      return;
    }

    if (consumedInitialInfoRef.current) {
      consumedInitialInfoRef.current = false;
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    posRepository
      .getVoidApproveInfo(token, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setInfo(data);
        setError(null);
        if (data.status === 'APPROVED') {
          setIsApproved(true);
        }
        setSecondsRemaining(computeRemainingSeconds(data.expires_at));
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setError((err as Error)?.message || 'Gagal memuat rincian permohonan void');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [token]);

  // Countdown timer without recreating interval every second
  const targetExpiresAt = info?.expires_at ?? null;
  const shouldTickCountdown =
    Boolean(targetExpiresAt) &&
    !isApproved &&
    info?.status !== 'EXPIRED' &&
    !info?.is_expired;

  useEffect(() => {
    if (!shouldTickCountdown || !targetExpiresAt) return;

    const tick = (): number => {
      const remaining = computeRemainingSeconds(targetExpiresAt);
      setSecondsRemaining(remaining);
      return remaining;
    };

    if (tick() <= 0) return;

    const interval = setInterval(() => {
      if (tick() <= 0) {
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [shouldTickCountdown, targetExpiresAt]);

  const handleApprove = async () => {
    if (!token || isSubmitting) return;

    setIsSubmitting(true);
    setError(null);

    try {
      await posRepository.approveVoidOneClick(token);
      setIsApproved(true);
    } catch (err) {
      setError((err as Error)?.message || 'Gagal menyetujui pembatalan');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isExpired =
    info?.is_expired ||
    (secondsRemaining !== null && secondsRemaining <= 0) ||
    info?.status === 'EXPIRED';

  if (loading) {
    return (
      <div
        data-testid="void-approve-loading"
        className="flex min-h-[100dvh] items-center justify-center bg-[#12110F] p-4 font-sans text-stone-100"
      >
        <div className="w-full max-w-sm rounded-2xl border border-stone-800 bg-[#1C1A18] p-6 space-y-4">
          <div className="h-5 w-1/2 mx-auto rounded bg-stone-800" />
          <div className="h-20 w-full rounded-xl bg-stone-800/80" />
          <p className="text-center text-xs font-medium text-stone-400">Memeriksa Tautan Persetujuan...</p>
        </div>
      </div>
    );
  }

  if (error && !info) {
    return (
      <div
        data-testid="void-approve-error"
        className="flex min-h-[100dvh] items-center justify-center bg-[#12110F] p-4 font-sans text-stone-100"
      >
        <div className="w-full max-w-sm rounded-2xl bg-[#1C1A18] p-6 text-center shadow-float border border-stone-800">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-rose-950 text-rose-300 font-semibold text-base mb-3 border border-rose-800">
            !
          </div>
          <h2 className="text-base font-semibold text-white">Tautan Tidak Valid</h2>
          <p className="mt-1 text-xs text-stone-300">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="owner-void-approve-container"
      className="flex min-h-[100dvh] items-center justify-center bg-stone-900 p-4 font-sans text-stone-100"
    >
      <div className="w-full max-w-[420px] rounded-2xl bg-stone-800 p-6 shadow-2xl border border-stone-700">
        {/* Header */}
        <div className="border-b border-stone-700 pb-4 text-center">
          <div className="mx-auto inline-flex rounded-2xl bg-stone-50 px-4 py-2 shadow-sm">
            <BrandLogo className="h-8 w-auto object-contain" />
          </div>
          <h1 className="mt-3 text-base font-semibold tracking-tight text-white uppercase">
            Otorisasi Pembatalan (Void)
          </h1>
          <p className="text-xs text-stone-300">
            Halaman Konfirmasi Pemilik (Owner)
          </p>
        </div>

        {/* Success Message if Already Approved */}
        {isApproved ? (
          <div
            data-testid="void-approved-banner"
            className="my-6 rounded-2xl bg-emerald-950/80 p-5 text-center border border-emerald-600/60"
          >
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-white mb-2">
              <CheckIcon className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-emerald-300">
              Transaksi Berhasil Dibatalkan
            </h3>
            <p className="mt-1 text-xs text-emerald-200">
              Struk #{info?.invoice_number} telah di-void. Stok inventori dan jurnal pembukuan telah disesuaikan secara otomatis.
            </p>
          </div>
        ) : isExpired ? (
          <div
            data-testid="void-expired-banner"
            className="my-6 rounded-2xl bg-amber-950/80 p-5 text-center border border-amber-600/60"
          >
            <h3 className="text-sm font-bold text-amber-300">
              Tautan Persetujuan Kedaluwarsa
            </h3>
            <p className="mt-1 text-xs text-amber-200">
              Batas waktu 5 menit telah habis. Kasir harus mengajukan permohonan baru dari layar kasir.
            </p>
          </div>
        ) : (
          <>
            {/* Expiration Countdown Bar */}
            {secondsRemaining !== null && (
              <div className="my-3 flex items-center justify-between rounded-xl bg-stone-900/80 px-3 py-2 text-xs">
                <span className="text-stone-300">Batas Waktu Persetujuan:</span>
                <span
                  data-testid="void-countdown-timer"
                  className="font-mono font-bold text-amber-400"
                >
                  {Math.floor(secondsRemaining / 60)}:
                  {(secondsRemaining % 60).toString().padStart(2, '0')}
                </span>
              </div>
            )}

            {/* Transaction Card */}
            <div className="mt-3 space-y-2 rounded-2xl bg-stone-900/60 p-4 border border-stone-700/60 text-xs">
              <div className="flex justify-between">
                <span className="text-stone-300">No. Invoice</span>
                <span className="font-mono font-bold text-white">{info?.invoice_number}</span>
              </div>

              <div className="flex justify-between">
                <span className="text-stone-300">Kasir Pemohon</span>
                <span className="font-semibold text-white">{info?.cashier_name}</span>
              </div>

              <div className="flex justify-between">
                <span className="text-stone-300">Metode Bayar</span>
                <span className="font-semibold text-white">{info?.payment_method}</span>
              </div>

              <div className="flex justify-between border-t border-stone-700/60 pt-2 text-sm font-semibold">
                <span className="text-stone-200">Total Nominal</span>
                <span className="text-emerald-400">
                  {formatRupiah(info?.total_amount || 0)}
                </span>
              </div>

              {/* Reason */}
              <div className="border-t border-stone-700/60 pt-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-300">
                  Alasan Kasir:
                </span>
                <p className="mt-0.5 rounded-lg bg-stone-950 p-2 text-xs text-amber-200">
                  "{info?.reason}"
                </p>
              </div>

              {/* Items Summary */}
              <div className="border-t border-stone-700/60 pt-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-300">
                  Daftar Item:
                </span>
                <div className="mt-1 space-y-1">
                  {info?.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between text-[11px] text-stone-300">
                      <span>{item.qty}x {item.name}</span>
                      <span className="font-mono text-stone-200">{formatRupiah(item.subtotal)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Error Message */}
            {error && (
              <div
                data-testid="void-approve-action-error"
                className="mt-3 rounded-xl bg-red-900/60 p-2.5 text-xs text-red-200 border border-red-700 text-center font-medium"
              >
                {error}
              </div>
            )}

            {/* 1 Big Red Button: SETUJUI PEMBATALAN SEKARANG */}
            <div className="mt-5">
              <button
                type="button"
                data-testid="one-click-approve-button"
                disabled={isSubmitting || isExpired}
                onClick={handleApprove}
                className="w-full rounded-2xl bg-red-600 py-3.5 text-sm font-semibold uppercase tracking-wider text-white shadow-xl hover:bg-red-500 active:scale-[0.98] transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    <span>Memproses Pembatalan...</span>
                  </>
                ) : (
                  <span>SETUJUI PEMBATALAN SEKARANG</span>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
