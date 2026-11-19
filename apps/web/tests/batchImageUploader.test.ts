import { describe, expect, it, vi } from 'vitest';
import {
  runBatchImageUploadQueue,
  type BatchPhotoUploadItem,
} from '../src/utils/batchImageUploader';

function makeFile(name: string, size = 2048): File {
  return new File([new Uint8Array(size)], name, { type: 'image/jpeg' });
}

describe('Batch Image Uploader Queue (Concurrency & Retry)', () => {
  it('processes compression and upload in bounded concurrency batches of 3 and tracks statuses', async () => {
    const items: BatchPhotoUploadItem[] = [
      { key: 'a.jpg', displayName: 'a.jpg', file: makeFile('a.jpg'), status: 'QUEUED', originalBytes: 2048 },
      { key: 'b.jpg', displayName: 'b.jpg', file: makeFile('b.jpg'), status: 'QUEUED', originalBytes: 2048 },
      { key: 'c.jpg', displayName: 'c.jpg', file: makeFile('c.jpg'), status: 'QUEUED', originalBytes: 2048 },
      { key: 'd.jpg', displayName: 'd.jpg', file: makeFile('d.jpg'), status: 'QUEUED', originalBytes: 2048 },
      { key: 'e.jpg', displayName: 'e.jpg', file: makeFile('e.jpg'), status: 'QUEUED', originalBytes: 2048 },
    ];

    let activeCount = 0;
    let maxConcurrentSeen = 0;
    const updates: Array<{ key: string; status?: string }> = [];

    const finalResults = await runBatchImageUploadQueue({
      items,
      concurrency: 3,
      compressFn: async () => {
        activeCount += 1;
        maxConcurrentSeen = Math.max(maxConcurrentSeen, activeCount);
        await new Promise((r) => setTimeout(r, 15));
        activeCount -= 1;
        return new Blob([new Uint8Array(512)], { type: 'image/webp' });
      },
      uploadFn: async () => {
        await new Promise((r) => setTimeout(r, 10));
        return { url: '/api/admin/images/products/ok.webp', key: 'products/ok.webp' };
      },
      onItemUpdate: (itemKey, patch) => {
        updates.push({ key: itemKey, status: patch.status });
      },
    });

    expect(maxConcurrentSeen).toBeGreaterThan(1);
    expect(maxConcurrentSeen).toBeLessThanOrEqual(3);
    expect(finalResults.every((r) => r.status === 'UPLOADED')).toBe(true);
    expect(finalResults.every((r) => r.compressedBytes === 512)).toBe(true);
    expect(updates.some((u) => u.key === 'a.jpg' && u.status === 'COMPRESSING')).toBe(true);
    expect(updates.some((u) => u.key === 'a.jpg' && u.status === 'UPLOADING')).toBe(true);
    expect(updates.some((u) => u.key === 'a.jpg' && u.status === 'UPLOADED')).toBe(true);
  });

  it('isolates failed uploads and skips already-UPLOADED items on retry', async () => {
    const compressMock = vi.fn(async () => new Blob([new Uint8Array(400)], { type: 'image/webp' }));
    let failSecondOnce = true;

    const uploadMock = vi.fn(async () => {
      // Fail the 2nd upload invocation on the initial run only
      if (uploadMock.mock.calls.length === 2 && failSecondOnce) {
        failSecondOnce = false;
        throw new Error('Koneksi R2 terputus');
      }
      return {
        url: `/api/admin/images/products/img-${uploadMock.mock.calls.length}.webp`,
        key: `products/img-${uploadMock.mock.calls.length}.webp`,
      };
    });

    const initialItems: BatchPhotoUploadItem[] = [
      { key: '1.jpg', displayName: '1.jpg', file: makeFile('1.jpg'), status: 'QUEUED', originalBytes: 1000 },
      { key: '2.jpg', displayName: '2.jpg', file: makeFile('2.jpg'), status: 'QUEUED', originalBytes: 1000 },
      { key: '3.jpg', displayName: '3.jpg', file: makeFile('3.jpg'), status: 'QUEUED', originalBytes: 1000 },
    ];

    const firstRun = await runBatchImageUploadQueue({
      items: initialItems,
      concurrency: 1,
      compressFn: compressMock,
      uploadFn: uploadMock,
    });

    expect(firstRun.map((r) => r.status)).toEqual(['UPLOADED', 'FAILED', 'UPLOADED']);
    expect(firstRun[1]?.error).toBe('Koneksi R2 terputus');
    expect(compressMock).toHaveBeenCalledTimes(3);
    expect(uploadMock).toHaveBeenCalledTimes(3);

    // Retry passing the exact previous state: only the FAILED item ('2.jpg') should run!
    const retryRun = await runBatchImageUploadQueue({
      items: firstRun,
      concurrency: 3,
      compressFn: compressMock,
      uploadFn: uploadMock,
    });

    expect(retryRun.map((r) => r.status)).toEqual(['UPLOADED', 'UPLOADED', 'UPLOADED']);
    expect(retryRun[1]?.error).toBeUndefined();
    expect(retryRun[1]?.uploadedUrl).toBe('/api/admin/images/products/img-4.webp');
    // Only 1 extra call for compression & upload (total 4, not 6)
    expect(compressMock).toHaveBeenCalledTimes(4);
    expect(uploadMock).toHaveBeenCalledTimes(4);
  });
});
