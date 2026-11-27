import { applyDealChange, applyDealChanges, type DealBook, type DealChange } from '@partner-desk/core';
import type { CreatedFile, DealBookStore, OwnerContext } from '../types';
import { MemoryFileStore } from './file-store';

class MemoryDealBookStore extends MemoryFileStore<DealBook, DealChange> implements DealBookStore {
  constructor() {
    super({ apply: applyDealChange, applyMany: applyDealChanges });
  }

  async create(_owner: OwnerContext, companyId: string): Promise<CreatedFile> {
    return this.put({ companyId, deals: [], registrations: [] });
  }
}

/** A Deals store in memory: for development, the demo and tests. */
export const createMemoryDealBookStore = (): DealBookStore => new MemoryDealBookStore();
