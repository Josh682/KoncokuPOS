import Dexie, { type EntityTable, type DexieOptions } from 'dexie';
import type {
  LocalProduct,
  LocalCustomer,
  LocalDiscount,
  SyncMeta,
  OfflineTxQueueItem,
} from '@koncoku/shared';

export type { LocalProduct, LocalCustomer, LocalDiscount, SyncMeta, OfflineTxQueueItem };

export class KoncokuLocalDB extends Dexie {
  products!: EntityTable<LocalProduct, 'id'>;
  discounts!: EntityTable<LocalDiscount, 'id'>;
  customers!: EntityTable<LocalCustomer, 'id'>;
  sync_meta!: EntityTable<SyncMeta, 'key'>;
  offline_tx_queue!: EntityTable<OfflineTxQueueItem, 'idempotency_key'>;

  constructor(dbName = 'KoncokuLocalDB', options?: DexieOptions) {
    super(dbName, options);
    this.version(1).stores({
      products: 'id, &sku, name, category, is_available',
      customers: 'id, &phone, name',
      sync_meta: 'key',
      offline_tx_queue: 'idempotency_key, created_at, status',
    });

    this.version(2)
      .stores({
        products: 'id, &sku, name, category, is_available',
        discounts: 'id, scope, product_id, is_active, start_at, end_at',
        customers: 'id, &phone, name, membership_type',
        sync_meta: 'key',
        offline_tx_queue: 'idempotency_key, created_at, status',
      })
      .upgrade(async (tx) => {
        // Force one-time fresh catalog sync when upgrading v1 -> v2 so discounts & membership_type hydrate
        await tx.table('sync_meta').delete('catalog_version');
      });
  }
}

// Global singleton instance for browser runtime
export const localDb = new KoncokuLocalDB();
