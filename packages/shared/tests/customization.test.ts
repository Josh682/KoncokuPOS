import { describe, it, expect } from 'vitest';
import {
  formatCustomizationNotes,
  CartItemInputSchema,
  ItemCustomizationSchema,
  type ItemCustomization,
} from '../src';

describe('Drink & Item Customization Schemas & Formatter', () => {
  it('validates ItemCustomizationSchema with all beverage options', () => {
    const valid: ItemCustomization = {
      temperature: 'ICE',
      sugar_level: 'LOW',
      ice_level: 'NORMAL',
      notes: 'tambah alat makan/tanpa nasi',
    };

    const parsed = ItemCustomizationSchema.parse(valid);
    expect(parsed.temperature).toBe('ICE');
    expect(parsed.sugar_level).toBe('LOW');
    expect(parsed.ice_level).toBe('NORMAL');
    expect(parsed.notes).toBe('tambah alat makan/tanpa nasi');
  });

  it('rejects invalid temperature or sugar level in ItemCustomizationSchema', () => {
    expect(() =>
      ItemCustomizationSchema.parse({
        temperature: 'WARM', // Invalid
      })
    ).toThrow();

    expect(() =>
      ItemCustomizationSchema.parse({
        sugar_level: 'EXTRA_SWEET', // Invalid
      })
    ).toThrow();
  });

  it('formats beverage notes with Ice, Sugar Level, and Ice Level', () => {
    const formatted = formatCustomizationNotes({
      temperature: 'ICE',
      sugar_level: 'LOW',
      ice_level: 'NORMAL',
    });

    expect(formatted).toBe('Ice, Low Sugar, Normal Ice');
  });

  it('formats beverage notes with Hot and No Sugar', () => {
    const formatted = formatCustomizationNotes({
      temperature: 'HOT',
      sugar_level: 'NO',
      ice_level: 'NORMAL', // Should be ignored when temperature is HOT
    });

    expect(formatted).toBe('Hot, No Sugar');
  });

  it('formats custom notes like "tambah alat makan/tanpa nasi" accurately', () => {
    const formatted = formatCustomizationNotes(
      {
        temperature: 'ICE',
        sugar_level: 'NORMAL',
        ice_level: 'LOW',
      },
      'tambah alat makan/tanpa nasi'
    );

    expect(formatted).toBe('Ice, Normal Sugar, Low Ice, tambah alat makan/tanpa nasi');
  });

  it('formats text-only note for non-beverages (e.g. snack/food)', () => {
    const formatted = formatCustomizationNotes(undefined, 'tambah alat makan/tanpa nasi');
    expect(formatted).toBe('tambah alat makan/tanpa nasi');
  });

  it('validates CartItemInputSchema accepting optional notes', () => {
    const parsed = CartItemInputSchema.parse({
      product_id: '01931000-0000-7000-8000-000000000010',
      qty: 2,
      notes: 'Ice, Low Sugar, tambah alat makan',
    });

    expect(parsed.notes).toBe('Ice, Low Sugar, tambah alat makan');
    expect(parsed.qty).toBe(2);
  });
});
