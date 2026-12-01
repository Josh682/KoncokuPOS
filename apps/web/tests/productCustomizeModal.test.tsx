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

    // 1. Suhu (no fire/ice icons, no parenthesized text)
    expect(html).toContain('HOT');
    expect(html).toContain('ICE');
    expect(html).not.toContain('🔥');
    expect(html).not.toContain('🧊');
    expect(html).not.toContain('(Panas)');
    expect(html).not.toContain('(Dingin)');

    // 2. Sugar Level (uniform: No, Less, Normal)
    expect(html).toContain('2. Tingkat Gula');
    expect(html).toContain('>No<');
    expect(html).toContain('>Less<');
    expect(html).toContain('>Normal<');
    expect(html).not.toContain('Tanpa Gula');
    expect(html).not.toContain('Sedikit');
    expect(html).not.toContain('(Sugar Level)');
    expect(html).not.toContain('(0%)');
    expect(html).not.toContain('(50%)');
    expect(html).not.toContain('(100%)');

    // 3. Ice Level (uniform: No, Less, Normal)
    expect(html).toContain('3. Tingkat Es');
    expect(html).not.toContain('Tanpa Es');
    expect(html).not.toContain('Sedikit Es');
    expect(html).not.toContain('Normal Es');
    expect(html).not.toContain('(Ice Level)');
    expect(html).not.toContain('(No Ice)');
    expect(html).not.toContain('(Low)');

    // 4. Catatan Tambahan (no quick note preset chips, no parenthesized hint)
    expect(html).toContain('modal-notes-input');
    expect(html).not.toContain('+ tambah alat makan');
    expect(html).not.toContain('+ tanpa nasi');
    expect(html).not.toContain('(Misal:');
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
