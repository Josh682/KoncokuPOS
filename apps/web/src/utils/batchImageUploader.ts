export type BatchPhotoTaskStatus =
  | 'QUEUED'
  | 'COMPRESSING'
  | 'UPLOADING'
  | 'UPLOADED'
  | 'FAILED';

export interface BatchPhotoUploadItem {
  key: string;
  displayName: string;
  file: File;
  status: BatchPhotoTaskStatus;
  originalBytes: number;
  compressedBytes?: number;
  uploadedUrl?: string;
  error?: string;
}

export interface RunBatchImageUploadParams {
  items: BatchPhotoUploadItem[];
  concurrency?: number;
  compressFn: (file: File) => Promise<Blob>;
  uploadFn: (blob: Blob) => Promise<{ url: string; key: string }>;
  onItemUpdate?: (itemKey: string, patch: Partial<BatchPhotoUploadItem>) => void;
}

/**
 * Runs client-side WebP compression + R2 upload in bounded concurrent batches.
 * Skips already-UPLOADED items so retry runs strictly reprocess failed/queued photos,
 * and isolates individual errors without aborting remaining queued files.
 */
export async function runBatchImageUploadQueue({
  items,
  concurrency = 3,
  compressFn,
  uploadFn,
  onItemUpdate,
}: RunBatchImageUploadParams): Promise<BatchPhotoUploadItem[]> {
  const results = items.map((item) => ({ ...item }));
  const pendingIndices: number[] = [];

  results.forEach((item, idx) => {
    if (item.status !== 'UPLOADED') {
      pendingIndices.push(idx);
    }
  });

  if (pendingIndices.length === 0) {
    return results;
  }

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(Math.floor(concurrency), pendingIndices.length));

  const updateItem = (idx: number, patch: Partial<BatchPhotoUploadItem>) => {
    const target = results[idx];
    if (!target) return;
    Object.assign(target, patch);
    onItemUpdate?.(target.key, patch);
  };

  const runWorker = async () => {
    while (cursor < pendingIndices.length) {
      const targetIdx = pendingIndices[cursor];
      cursor += 1;
      if (targetIdx === undefined) return;

      const current = results[targetIdx];
      if (!current) continue;

      try {
        updateItem(targetIdx, { status: 'COMPRESSING', error: undefined });
        const compressedBlob = await compressFn(current.file);

        updateItem(targetIdx, {
          status: 'UPLOADING',
          compressedBytes: compressedBlob.size,
        });
        const uploaded = await uploadFn(compressedBlob);

        updateItem(targetIdx, {
          status: 'UPLOADED',
          compressedBytes: compressedBlob.size,
          uploadedUrl: uploaded.url,
          error: undefined,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal mengompresi atau mengunggah foto';
        updateItem(targetIdx, {
          status: 'FAILED',
          error: message,
        });
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}
