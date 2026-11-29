import type { DealBook, DealBookChange, DealEntity } from '@partner-desk/core';
import { SHEET_COPY } from '@partner-desk/copy';
import { encodeDeals } from '../sheet-codec/encode';
import type { CreatedFile, DealBookStore, OwnerContext } from '../types';
import { GoogleWorkbookStore, type GoogleStoreOptions } from './workbook-store';
import { DEALS_SPEC } from '../workbook/writer';

/** The Deals workbook, one per company, named "PartnerStandard Desk – Deals". */
class GoogleDealBookStore extends GoogleWorkbookStore<DealBook, DealBookChange, DealEntity> implements DealBookStore {
  constructor(options: GoogleStoreOptions) {
    super(DEALS_SPEC, options);
  }

  create(owner: OwnerContext, companyId: string): Promise<CreatedFile> {
    const book: DealBook = { companyId, deals: [], registrations: [], dealFlows: [], crm: [] };
    return this.createFile(owner, SHEET_COPY.DRIVE.dealsFile, encodeDeals(book, { appUrl: `${this.appBaseUrl}/deals` }));
  }
}

/** A Deals store on the person's Google Drive. Wrap it in `cacheReads(serializeApplies(...))` in the app. */
export const createGoogleDealBookStore = (options: GoogleStoreOptions): DealBookStore => new GoogleDealBookStore(options);
