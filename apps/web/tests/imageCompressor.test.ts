import { describe, it, expect, vi, beforeEach } from 'vitest';
import { compressImageToWebp, MAX_IMAGE_BYTES } from '../src/utils/imageCompressor';

describe('Stage 5 — Image Compressor Utility (< 40KB WebP)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('guarantees compressed output size is strictly < 40KB (40960 bytes)', async () => {
    // Mock HTMLCanvasElement and Image
    const mockToBlob = vi.fn((callback: (blob: Blob | null) => void) => {
      // Simulate generating 15KB WebP blob
      const smallBlob = new Blob([new Uint8Array(15360)], { type: 'image/webp' });
      callback(smallBlob);
    });

    const mockGetContext = vi.fn(() => ({
      drawImage: vi.fn(),
    }));

    const mockDocument = {
      createElement: vi.fn((tagName: string) => {
        if (tagName.toLowerCase() === 'canvas') {
          return {
            width: 0,
            height: 0,
            getContext: mockGetContext,
            toBlob: mockToBlob,
          } as unknown as HTMLCanvasElement;
        }
        return {} as HTMLElement;
      }),
    };

    vi.stubGlobal('document', mockDocument);
    vi.stubGlobal('window', globalThis);

    // Mock window.Image
    class MockImage {
      width = 1200;
      height = 800;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      src = '';
      constructor() {
        setTimeout(() => {
          if (this.onload) this.onload();
        }, 10);
      }
    }
    vi.stubGlobal('Image', MockImage);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-url'),
      revokeObjectURL: vi.fn(),
    });

    const originalFile = new File([new Uint8Array(500000)], 'huge-photo.jpg', {
      type: 'image/jpeg',
    });

    const compressed = await compressImageToWebp(originalFile, {
      maxDimension: 400,
      maxBytes: MAX_IMAGE_BYTES,
    });

    expect(compressed).toBeDefined();
    expect(compressed.size).toBeLessThan(MAX_IMAGE_BYTES);
    expect(compressed.type).toBe('image/webp');
  });

  it('bypasses compression if file is already WebP and strictly < 40KB', async () => {
    const smallWebp = new Blob([new Uint8Array(5000)], { type: 'image/webp' });
    const result = await compressImageToWebp(smallWebp);
    expect(result).toBe(smallWebp);
    expect(result.size).toBe(5000);
  });
});
