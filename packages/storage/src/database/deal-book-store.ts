import type { DealBook, DealBookChange, DealEntity } from '@partner-desk/core';
import { encodeDeals } from '../sheet-codec/encode';
import type { CreatedFile, DealBookStore, OwnerContext } from '../types';
import { DEALS_SPEC } from '../workbook/writer';
import { DatabaseWorkbookStore, type DatabaseStoreOptions } from './workbook-store';

/** The Deals workbook in the database, one per company, as the Google store makes it. */
class DatabaseDealBookStore extends DatabaseWorkbookStore<DealBook, DealBookChange, DealEntity> implements DealBookStore {
  constructor(options: DatabaseStoreOptions) {
    super(DEALS_SPEC, 'deals', options);
  }

  create(_owner: OwnerContext, companyId: string): Promise<CreatedFile> {
    const book: DealBook = { companyId, deals: [], registrations: [], dealFlows: [], crm: [] };
    return this.createFile(companyId, encodeDeals(book, { appUrl: `${this.appBaseUrl}/deals` }));
  }
}

/** A Deals store in the database. Wrap it in `serializeApplies(...)` in the app; no read cache. */
export const createDatabaseDealBookStore = (options: DatabaseStoreOptions): DealBookStore => new DatabaseDealBookStore(options);
