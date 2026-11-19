import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { LocalProduct } from '@koncoku/shared';
import { ProductCustomizeModal } from '../src/components/pos/ProductCustomizeModal';

describe('ProductCustomizeModal Visual & Form Rendering', () => {
  const coffeeDrink: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000011',
    sku: 'COF-LAT-01',
    name: 'Caffe Latte',
    category: 'COFFEE',
    inventory_type: 'AVAILABILITY_ONLY',
    sell_price: 28000,
    cost_price: 9000,
    stock_qty: 0,
    unit: 'cup',
    is_available: 1,
    image_url: null,
    version: 1,
  } as unknown as LocalProduct;

  it('renders drink modal with Suhu, Sugar Level, Ice Level, and Notes', () => {
    const html = renderToStaticMarkup(
      <ProductCustomizeModal
        product={coffeeDrink}
        isOpen={true}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    // Header info
    expect(html).toContain('Caffe Latte');
    expect(html).toContain('COFFEE');
    expect(html).toContain('Rp 28.000');

    // 1. Suhu
    expect(html).toContain('HOT (Panas)');
    expect(html).toContain('ICE (Dingin)');

    // 2. Sugar Level
    expect(html).toContain('Tanpa Gula (0%)');
    expect(html).toContain('Sedikit (50%)');
    expect(html).toContain('Normal (100%)');

    // 3. Ice Level
    expect(html).toContain('Tanpa Es (No Ice)');
    expect(html).toContain('Sedikit Es (Low)');
    expect(html).toContain('Normal Es');

    // 4. Catatan Tambahan & Presets
    expect(html).toContain('tambah alat makan');
    expect(html).toContain('tanpa nasi');
    expect(html).toContain('modal-notes-input');
  });

  it('does not render when isOpen is false', () => {
    const html = renderToStaticMarkup(
      <ProductCustomizeModal
        product={coffeeDrink}
        isOpen={false}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(html).toBe('');
  });
});
