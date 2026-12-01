import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangleIcon,
  CheckIcon,
  CloudUploadIcon,
  CogIcon,
  DownloadIcon,
  HourglassIcon,
  ImageIcon,
  RefreshIcon,
  XIcon,
} from '../common/Icons';
import { type AdminBulkImportProductItem } from '@koncoku/shared';
import { posRepository, type BulkImportProductsResult, type IPosRepository } from '../../services/posRepository';
import {
  runBatchImageUploadQueue,
  type BatchPhotoUploadItem,
} from '../../utils/batchImageUploader';
import {
  downloadMenuTemplateXlsx,
  matchPhotoFilesToRows,
  parseMenuExcelFile,
  type ParseMenuImportResult,
} from '../../utils/excelUtils';
import { formatRupiah } from '../../utils/format';
import { compressImageToWebp, MAX_IMAGE_BYTES } from '../../utils/imageCompressor';
import { useModalDialog } from './useModalDialog';

export interface CatalogImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported: () => Promise<void> | void;
  repository?: Pick<IPosRepository, 'bulkImportProducts'> &
    Partial<Pick<IPosRepository, 'uploadImage'>>;
}

const PHOTO_UPLOAD_CONCURRENCY = 3;

function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const CatalogImportModal: React.FC<CatalogImportModalProps> = ({
  isOpen,
  onClose,
  onImported,
  repository = posRepository,
}) => {
  const titleId = useId();
  const previewTitleId = useId();
  const excelInputId = useId();
  const photoInputId = useId();
  const photoHelpId = useId();
  const progressId = useId();

  const photoInputRef = useRef<HTMLInputElement>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [selectedFileName, setSelectedFileName] = useState('');
  const [parseResult, setParseResult] = useState<ParseMenuImportResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const [selectedPhotoFiles, setSelectedPhotoFiles] = useState<File[]>([]);
  const [photoPreviewUrls, setPhotoPreviewUrls] = useState<Record<string, string>>({});
  const [photoTasksByKey, setPhotoTasksByKey] = useState<Record<string, BatchPhotoUploadItem>>({});

  const [isProcessingPhotos, setIsProcessingPhotos] = useState(false);
  const [isImportingCatalog, setIsImportingCatalog] = useState(false);
  const [submitResult, setSubmitResult] = useState<BulkImportProductsResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isSubmitting = isProcessingPhotos || isImportingCatalog;

  // Manage local thumbnail object URLs cleanly without memory leaks
  useEffect(() => {
    if (
      selectedPhotoFiles.length === 0 ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      setPhotoPreviewUrls({});
      return;
    }

    const nextUrls: Record<string, string> = {};
    for (const file of selectedPhotoFiles) {
      const key = file.name.trim().toLowerCase();
      if (key && !nextUrls[key]) {
        nextUrls[key] = URL.createObjectURL(file);
      }
    }
    setPhotoPreviewUrls(nextUrls);

    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        Object.values(nextUrls).forEach((url) => URL.revokeObjectURL(url));
      }
    };
  }, [selectedPhotoFiles]);

  const photoMatch = useMemo(() => {
    return matchPhotoFilesToRows(parseResult?.rows ?? [], selectedPhotoFiles);
  }, [parseResult?.rows, selectedPhotoFiles]);

  const photoTaskList = useMemo(() => Object.values(photoTasksByKey), [photoTasksByKey]);
  const failedPhotoTasks = useMemo(
    () => photoTaskList.filter((t) => t.status === 'FAILED'),
    [photoTaskList]
  );
  const uploadedPhotoCount = useMemo(
    () => photoTaskList.filter((t) => t.status === 'UPLOADED').length,
    [photoTaskList]
  );
  const completedPhotoCount = useMemo(
    () => photoTaskList.filter((t) => t.status === 'UPLOADED' || t.status === 'FAILED').length,
    [photoTaskList]
  );
  const activePhotoTask = useMemo(
    () =>
      photoTaskList.find((t) => t.status === 'COMPRESSING' || t.status === 'UPLOADING') ?? null,
    [photoTaskList]
  );

  const handleCloseReset = () => {
    setSelectedFileName('');
    setParseResult(null);
    setParseError(null);
    setSelectedPhotoFiles([]);
    setPhotoTasksByKey({});
    setIsProcessingPhotos(false);
    setIsImportingCatalog(false);
    setSubmitResult(null);
    setSubmitError(null);
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
    onClose();
  };

  const { dialogProps, requestClose } = useModalDialog(isOpen, handleCloseReset, isSubmitting);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setSubmitResult(null);
    setSubmitError(null);
    setParseError(null);
    setPhotoTasksByKey({});
    if (!file) {
      setSelectedFileName('');
      setParseResult(null);
      return;
    }

    setSelectedFileName(file.name);
    try {
      const parsed = await parseMenuExcelFile(file);
      if (!isMountedRef.current) return;
      if (parsed.rows.length === 0) {
        setParseError('File Excel tidak memiliki baris data (hanya header atau kosong).');
        setParseResult(null);
        return;
      }
      setParseResult(parsed);
    } catch (err) {
      if (!isMountedRef.current) return;
      setParseError(err instanceof Error ? err.message : 'Gagal membaca file Excel');
      setParseResult(null);
    }
  };

  const handlePhotoFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    setSubmitResult(null);
    setSubmitError(null);
    setPhotoTasksByKey({});
    setSelectedPhotoFiles(files);
  };

  const handleClearPhotos = () => {
    setSelectedPhotoFiles([]);
    setPhotoTasksByKey({});
    setSubmitResult(null);
    setSubmitError(null);
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  };

  const commitCatalogImport = async (urlByKey: Map<string, string>) => {
    if (
      !isMountedRef.current ||
      !parseResult ||
      parseResult.invalidCount > 0 ||
      parseResult.validItems.length === 0
    ) {
      return;
    }
    setIsImportingCatalog(true);
    setSubmitError(null);

    try {
      const payloadItems: AdminBulkImportProductItem[] = parseResult.rows
        .filter((row) => row.item)
        .map((row) => {
          const match = photoMatch.byRowNumber[row.rowNumber];
          const uploadedUrl = match?.matchKey ? urlByKey.get(match.matchKey) : undefined;
          return uploadedUrl
            ? { ...row.item!, image_url: uploadedUrl }
            : row.item!;
        });

      const res = await repository.bulkImportProducts(payloadItems);
      if (!isMountedRef.current) return;
      setSubmitResult(res);
      await onImported();
    } catch (err) {
      if (!isMountedRef.current) return;
      setSubmitError(err instanceof Error ? err.message : 'Gagal mengimpor menu Excel');
    } finally {
      if (isMountedRef.current) {
        setIsImportingCatalog(false);
      }
    }
  };

  const handleImportSubmit = async (skipFailedPhotos = false) => {
    if (
      isSubmitting ||
      !parseResult ||
      parseResult.invalidCount > 0 ||
      parseResult.validItems.length === 0
    ) {
      return;
    }
    setSubmitResult(null);
    setSubmitError(null);

    const matchedFiles = photoMatch.matchedUniqueFiles;
    if (matchedFiles.length === 0) {
      await commitCatalogImport(new Map());
      return;
    }

    if (skipFailedPhotos) {
      const uploadedUrls = new Map<string, string>();
      for (const task of Object.values(photoTasksByKey)) {
        if (task.status === 'UPLOADED' && task.uploadedUrl) {
          uploadedUrls.set(task.key, task.uploadedUrl);
        }
      }
      await commitCatalogImport(uploadedUrls);
      return;
    }

    // Build queue reusing any previously UPLOADED items on retry
    const initialTasks: BatchPhotoUploadItem[] = matchedFiles.map((mf) => {
      const existing = photoTasksByKey[mf.key];
      if (
        existing &&
        existing.status === 'UPLOADED' &&
        existing.uploadedUrl &&
        existing.originalBytes === mf.file.size
      ) {
        return existing;
      }
      return {
        key: mf.key,
        displayName: mf.displayName,
        file: mf.file,
        status: 'QUEUED',
        originalBytes: mf.file.size,
      };
    });

    const initialMap: Record<string, BatchPhotoUploadItem> = {};
    for (const item of initialTasks) {
      initialMap[item.key] = item;
    }
    setPhotoTasksByKey(initialMap);

    const uploadImageFn =
      repository.uploadImage?.bind(repository) ?? posRepository.uploadImage.bind(posRepository);

    setIsProcessingPhotos(true);
    const finalTasks = await runBatchImageUploadQueue({
      items: initialTasks,
      concurrency: PHOTO_UPLOAD_CONCURRENCY,
      compressFn: (file) =>
        compressImageToWebp(file, { maxDimension: 400, maxBytes: MAX_IMAGE_BYTES }),
      uploadFn: (blob) => uploadImageFn(blob),
      onItemUpdate: (itemKey, patch) => {
        if (!isMountedRef.current) return;
        setPhotoTasksByKey((prev) => {
          const current = prev[itemKey];
          if (!current) return prev;
          return {
            ...prev,
            [itemKey]: { ...current, ...patch },
          };
        });
      },
    });
    if (!isMountedRef.current) return;
    setIsProcessingPhotos(false);

    const nextMap: Record<string, BatchPhotoUploadItem> = {};
    const uploadedUrls = new Map<string, string>();
    let failedCount = 0;

    for (const task of finalTasks) {
      nextMap[task.key] = task;
      if (task.status === 'UPLOADED' && task.uploadedUrl) {
        uploadedUrls.set(task.key, task.uploadedUrl);
      } else if (task.status === 'FAILED') {
        failedCount += 1;
      }
    }
    if (!isMountedRef.current) return;
    setPhotoTasksByKey(nextMap);

    if (failedCount > 0) {
      setSubmitError(
        `${failedCount} foto gagal dikompresi atau diunggah. Klik "Ulangi Foto Gagal" atau pilih "Tetap Import Tanpa Foto Gagal".`
      );
      return;
    }

    await commitCatalogImport(uploadedUrls);
  };

  const canSubmit =
    Boolean(parseResult) &&
    parseResult!.validItems.length > 0 &&
    parseResult!.invalidCount === 0 &&
    !isSubmitting;

  return (
    <dialog
      {...dialogProps}
      aria-labelledby={titleId}
      data-testid="catalog-import-dialog"
      className="m-auto w-[calc(100%-2rem)] max-w-5xl rounded-2xl border border-stone-200 bg-white p-0 text-stone-900 shadow-float backdrop:bg-stone-950/45 backdrop:backdrop-blur-xs open:flex open:flex-col max-h-[92dvh] overflow-hidden"
    >
      <div className="flex max-h-[92dvh] flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-stone-200 bg-[#FDFBF7] px-6 py-4">
          <div>
            <h2 id={titleId} className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <DownloadIcon className="h-4 w-4 shrink-0 text-stone-600" />
              <span>Import Menu Massal via Excel (.xlsx) &amp; Foto Produk</span>
            </h2>
            <p className="mt-0.5 text-xs text-stone-600">
              Upsert produk katalog secara atomik berdasarkan SKU dengan dukungan kompresi WebP
              &lt; 40 KB dan upload foto bertahap.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Tutup modal import Excel"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 disabled:opacity-50"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
          {/* Mandatory 6 Columns + 1 Optional Photo Column Spec */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="space-y-1">
              <div className="font-semibold text-amber-950 uppercase tracking-wider">
                6 Kolom Wajib File Excel + 1 Kolom Opsional
              </div>
              <p className="text-amber-900">
                Wajib: <span className="font-mono font-bold">SKU</span>,{' '}
                <span className="font-mono font-bold">Nama Item</span>,{' '}
                <span className="font-mono font-bold">Kategori</span>,{' '}
                <span className="font-mono font-bold">Tipe Inventory</span> (
                <code>AVAILABILITY_ONLY</code> / <code>TRACKED_STOCK</code>),{' '}
                <span className="font-mono font-bold">HPP</span>,{' '}
                <span className="font-mono font-bold">Harga Jual</span>.
              </p>
              <p className="text-amber-900">
                Opsional: <span className="font-mono font-bold">Nama File Foto</span> (contoh:{' '}
                <code>vanilla-latte.jpg</code> — kosongkan jika belum ada foto).
              </p>
            </div>
            <button
              type="button"
              data-testid="download-menu-template-button"
              onClick={() => void downloadMenuTemplateXlsx()}
              className="rounded-xl border border-amber-400 bg-white px-3.5 py-2 font-bold text-amber-900 shadow-xs hover:bg-amber-100 active:scale-95 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
            >
              ⬇️ Unduh Template .xlsx
            </button>
          </div>

          {/* Two File Inputs: Excel + Multi-File Local Photos */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor={excelInputId}
                className="block font-bold text-stone-700 uppercase tracking-wider"
              >
                1. Pilih File Excel (.xlsx / .xls / .csv)
              </label>
              <input
                id={excelInputId}
                data-testid="menu-excel-file-input"
                type="file"
                accept=".xlsx,.xls,.csv"
                disabled={isSubmitting}
                onChange={handleFileChange}
                className="mt-1.5 block w-full rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-3 text-xs text-stone-700 file:mr-3 file:rounded-xl file:border-0 file:bg-stone-900 file:px-3.5 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-stone-800 disabled:opacity-50"
              />
              {selectedFileName && (
                <div className="mt-1 text-[11px] font-mono text-stone-600">
                  File Excel: <strong>{selectedFileName}</strong>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={photoInputId}
                  className="block font-bold text-stone-700 uppercase tracking-wider"
                >
                  2. Pilih Banyak File Foto Lokal (Opsional)
                </label>
                {selectedPhotoFiles.length > 0 && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleClearPhotos}
                    data-testid="clear-bulk-photos-button"
                    className="text-[11px] font-bold text-rose-700 hover:underline disabled:opacity-50"
                  >
                    Hapus Foto ({selectedPhotoFiles.length})
                  </button>
                )}
              </div>
              <input
                ref={photoInputRef}
                id={photoInputId}
                data-testid="menu-photos-file-input"
                type="file"
                accept="image/*"
                multiple
                disabled={isSubmitting}
                aria-describedby={photoHelpId}
                onChange={handlePhotoFilesChange}
                className="mt-1.5 block w-full rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-3 text-xs text-stone-700 file:mr-3 file:rounded-xl file:border-0 file:bg-amber-700 file:px-3.5 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-amber-800 disabled:opacity-50"
              />
              <span id={photoHelpId} className="mt-1 block text-[11px] text-stone-600">
                Pilih sekaligus foto-foto produk sesuai kolom <code>Nama File Foto</code>. Tiap foto
                dikompresi otomatis ke <code>.webp &lt; 40 KB</code> dalam antrean{' '}
                {PHOTO_UPLOAD_CONCURRENCY} foto per giliran.
              </span>
            </div>
          </div>

          {parseError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-3 font-semibold text-red-700"
            >
              {parseError}
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              data-testid="bulk-import-error-banner"
              className="rounded-xl border border-red-200 bg-red-50 p-3 font-semibold text-red-700"
            >
              {submitError}
            </div>
          )}

          {submitResult && (
            <div
              role="status"
              data-testid="bulk-import-success-banner"
              className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 font-bold text-emerald-800"
            >
              Import selesai! Total {submitResult.imported_count} menu diproses (
              {submitResult.created_count} menu baru ditambahkan, {submitResult.updated_count} menu
              diperbarui
              {uploadedPhotoCount > 0 ? `, ${uploadedPhotoCount} foto diunggah ke katalog` : ''}).
            </div>
          )}

          {/* Staged Batch Photo Compression & Upload Progress */}
          {photoTaskList.length > 0 && (
            <div
              data-testid="bulk-photo-progress-panel"
              className="rounded-2xl border border-stone-200 bg-stone-50 p-4 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={progressId} className="font-semibold text-stone-900 uppercase">
                  Progres Kompresi &amp; Upload Foto ({completedPhotoCount}/{photoTaskList.length})
                </label>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">
                    <CheckIcon className="h-3 w-3 shrink-0" />
                    <span>Sukses: {uploadedPhotoCount}</span>
                  </span>
                  {failedPhotoTasks.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-rose-800">
                      <XIcon className="h-3 w-3 shrink-0" />
                      <span>Gagal: {failedPhotoTasks.length}</span>
                    </span>
                  )}
                </div>
              </div>

              <progress
                id={progressId}
                data-testid="bulk-photo-progress-bar"
                value={completedPhotoCount}
                max={photoTaskList.length}
                className="w-full h-2.5 accent-amber-600"
              />

              <div role="status" aria-live="polite" className="text-[11px] text-stone-700">
                {isProcessingPhotos && activePhotoTask
                  ? `Sedang memproses (${activePhotoTask.status === 'COMPRESSING' ? 'kompresi WebP' : 'mengunggah ke R2'}): ${activePhotoTask.displayName}...`
                  : isImportingCatalog
                    ? 'Semua foto siap. Menyimpan data menu ke database...'
                    : failedPhotoTasks.length > 0
                      ? `${failedPhotoTasks.length} foto gagal diunggah. Anda dapat mengulang khusus foto yang gagal.`
                      : `Seluruh ${uploadedPhotoCount} foto selesai dikompresi & diunggah.`}
              </div>
            </div>
          )}

          {/* Validation Summary & Preview Table */}
          {parseResult && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id={previewTitleId} className="font-semibold text-stone-900 uppercase">
                  Pratinjau Data Excel &amp; Pencocokan Foto ({parseResult.rows.length} baris)
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                    <CheckIcon className="h-3 w-3 shrink-0" />
                    <span>Data Valid: {parseResult.validItems.length}</span>
                  </span>
                  {parseResult.invalidCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-800">
                      <XIcon className="h-3 w-3 shrink-0" />
                      <span>Error Excel: {parseResult.invalidCount}</span>
                    </span>
                  )}
                  {photoMatch.matchedRowCount > 0 && (
                    <span
                      data-testid="photo-match-count-badge"
                      className="inline-flex items-center gap-1 rounded-md bg-coffee-100 px-2.5 py-0.5 font-medium text-coffee-900"
                    >
                      <ImageIcon className="h-3 w-3 shrink-0" />
                      <span>Foto Cocok: {photoMatch.matchedRowCount}</span>
                    </span>
                  )}
                  {(photoMatch.missingRowCount > 0 || photoMatch.ambiguousRowCount > 0) && (
                    <span
                      data-testid="photo-missing-count-badge"
                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-900"
                    >
                      <AlertTriangleIcon className="h-3 w-3 shrink-0" />
                      <span>
                        Foto Belum Ditemukan:{' '}
                        {photoMatch.missingRowCount + photoMatch.ambiguousRowCount}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {(photoMatch.missingRowCount > 0 || photoMatch.ambiguousRowCount > 0) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  Baris dengan status foto <strong>Belum ditemukan</strong> tetap dapat diimpor
                  (foto produk lama tidak berubah, atau produk baru tanpa foto) apabila 6 kolom
                  wajib valid.
                </div>
              )}

              {photoMatch.unusedFiles.length > 0 && (
                <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-[11px] text-stone-700">
                  Info: {photoMatch.unusedFiles.length} file foto terpilih tidak tercantum pada kolom{' '}
                  <code>Nama File Foto</code> di Excel:{' '}
                  <span className="font-mono">
                    {photoMatch.unusedFiles
                      .slice(0, 4)
                      .map((f) => f.name)
                      .join(', ')}
                    {photoMatch.unusedFiles.length > 4
                      ? ` (+${photoMatch.unusedFiles.length - 4} lainnya)`
                      : ''}
                  </span>
                </div>
              )}

              <div
                tabIndex={0}
                role="region"
                aria-labelledby={previewTitleId}
                className="max-h-72 overflow-auto rounded-2xl border border-stone-200"
              >
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-stone-50 border-b border-stone-200">
                    <tr className="font-bold text-stone-600 uppercase">
                      <th scope="col" className="py-2.5 px-3 bg-stone-50">Baris</th>
                      <th scope="col" className="py-2.5 px-3 bg-stone-50">SKU</th>
                      <th scope="col" className="py-2.5 px-3 bg-stone-50">Nama Item</th>
                      <th scope="col" className="py-2.5 px-3 bg-stone-50">Kategori</th>
                      <th scope="col" className="py-2.5 px-3 bg-stone-50">Tipe Inventory</th>
                      <th scope="col" className="py-2.5 px-3 bg-stone-50 text-right">HPP</th>
                      <th scope="col" className="py-2.5 px-3 bg-stone-50 text-right">Harga Jual</th>
                      <th scope="col" className="py-2.5 px-3 bg-stone-50">Foto Produk</th>
                      <th scope="col" className="py-2.5 px-3 bg-stone-50">Status Excel</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {parseResult.rows.map((r) => {
                      const match = photoMatch.byRowNumber[r.rowNumber];
                      const task = match?.matchKey ? photoTasksByKey[match.matchKey] : undefined;
                      const thumbUrl = match?.matchKey
                        ? photoPreviewUrls[match.matchKey]
                        : undefined;

                      return (
                        <tr
                          key={r.rowNumber}
                          className={r.isValid ? 'bg-white' : 'bg-rose-50/70 text-rose-900'}
                        >
                          <td className="py-2 px-3 font-mono text-stone-500">#{r.rowNumber}</td>
                          <td className="py-2 px-3 font-mono font-bold">{r.sku || '-'}</td>
                          <td className="py-2 px-3 font-semibold">{r.name || '-'}</td>
                          <td className="py-2 px-3 font-mono">{r.categoryLabel}</td>
                          <td className="py-2 px-3 font-mono">{r.inventoryTypeLabel}</td>
                          <td className="py-2 px-3 text-right font-mono">
                            {r.item ? formatRupiah(r.item.cost_price) : r.costPriceLabel}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold">
                            {r.item ? formatRupiah(r.item.sell_price) : r.sellPriceLabel}
                          </td>
                          <td className="py-2 px-3">
                            {match?.status === 'NONE' && (
                              <span className="text-[11px] text-stone-400">— Tanpa foto</span>
                            )}
                            {match?.status === 'MISSING' && (
                              <div className="space-y-0.5">
                                <div className="font-mono text-[11px] text-stone-700">
                                  {match.requestedName}
                                </div>
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                  <AlertTriangleIcon className="h-3 w-3 shrink-0" />
                                  <span>Belum ditemukan</span>
                                </span>
                              </div>
                            )}
                            {match?.status === 'AMBIGUOUS' && (
                              <div className="space-y-0.5">
                                <div className="font-mono text-[11px] text-stone-700">
                                  {match.requestedName}
                                </div>
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                  <AlertTriangleIcon className="h-3 w-3 shrink-0" />
                                  <span>Nama ganda (tulis ekstensi)</span>
                                </span>
                              </div>
                            )}
                            {match?.status === 'MATCHED' && (
                              <div className="flex items-center gap-2">
                                {thumbUrl && (
                                  <img
                                    src={thumbUrl}
                                    alt={match.file?.name || 'Pratinjau foto'}
                                    className="h-8 w-8 rounded-lg object-cover border border-stone-200 shrink-0"
                                  />
                                )}
                                <div className="min-w-0 space-y-0.5">
                                  <div className="font-mono text-[11px] text-stone-800 truncate max-w-[140px]">
                                    {match.file?.name}
                                  </div>
                                  {!task && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-coffee-100 px-2 py-0.5 text-[11px] font-medium text-coffee-900">
                                      <CheckIcon className="h-3 w-3 shrink-0" />
                                      <span>Cocok ({formatKb(match.file?.size || 0)})</span>
                                    </span>
                                  )}
                                  {task?.status === 'QUEUED' && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                                      <HourglassIcon className="h-3 w-3 shrink-0" />
                                      <span>Antre upload</span>
                                    </span>
                                  )}
                                  {task?.status === 'COMPRESSING' && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                                      <CogIcon className="h-3 w-3 shrink-0 animate-spin" />
                                      <span>Kompresi...</span>
                                    </span>
                                  )}
                                  {task?.status === 'UPLOADING' && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-coffee-100 px-2 py-0.5 text-[11px] font-medium text-coffee-900">
                                      <CloudUploadIcon className="h-3 w-3 shrink-0" />
                                      <span>Mengunggah...</span>
                                    </span>
                                  )}
                                  {task?.status === 'UPLOADED' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                      <CheckIcon className="h-3 w-3 shrink-0" />
                                      <span>Siap ({formatKb(task.compressedBytes || task.originalBytes)})</span>
                                    </span>
                                  )}
                                  {task?.status === 'FAILED' && (
                                    <span
                                      title={task.error}
                                      className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800"
                                    >
                                      <XIcon className="h-3 w-3 shrink-0" />
                                      <span>Gagal{task.error ? `: ${task.error}` : ''}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            {r.isValid ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                <CheckIcon className="h-3 w-3 shrink-0" />
                                <span>Valid</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700">
                                <XIcon className="h-3 w-3 shrink-0" />
                                <span>{r.errors.join('; ')}</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {parseResult.invalidCount > 0 && (
                <p className="text-[11px] font-semibold text-rose-700">
                  Perbaiki {parseResult.invalidCount} baris bermasalah di file Excel dan unggah ulang
                  sebelum melanjutkan import.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3.5">
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            Tutup
          </button>

          {failedPhotoTasks.length > 0 && !isSubmitting && (
            <>
              <button
                type="button"
                data-testid="skip-failed-photos-import-button"
                onClick={() => void handleImportSubmit(true)}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-800 hover:bg-stone-100 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
              >
                Tetap Import Tanpa Foto Gagal
              </button>
              <button
                type="button"
                data-testid="retry-failed-photos-button"
                onClick={() => void handleImportSubmit(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
              >
                <RefreshIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Ulangi Foto Gagal ({failedPhotoTasks.length})</span>
              </button>
            </>
          )}

          {failedPhotoTasks.length === 0 && (
            <button
              type="button"
              data-testid="confirm-bulk-import-button"
              disabled={!canSubmit}
              onClick={() => void handleImportSubmit(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
            >
              {isProcessingPhotos ? (
                `Memproses Foto (${completedPhotoCount}/${photoTaskList.length})...`
              ) : isImportingCatalog ? (
                'Menyimpan Katalog...'
              ) : (
                <>
                  <DownloadIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {photoMatch.matchedUniqueFiles.length > 0
                      ? `Import ${parseResult?.validItems.length || 0} Menu & ${photoMatch.matchedUniqueFiles.length} Foto`
                      : `Import ${parseResult?.validItems.length || 0} Menu`}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
};
