import { applyDealChange, applyDealChanges, type DealBook, type DealBookChange } from '@partner-desk/core';
import type { CreatedFile, DealBookStore, OwnerContext } from '../types';
import { MemoryFileStore } from './file-store';

class MemoryDealBookStore extends MemoryFileStore<DealBook, DealBookChange> implements DealBookStore {
  constructor() {
    super({ apply: applyDealChange, applyMany: applyDealChanges });
  }

  async create(_owner: OwnerContext, companyId: string): Promise<CreatedFile> {
    return this.put({ companyId, deals: [], registrations: [], dealFlows: [], crm: [] });
  }
}

/** A Deals store in memory: for development, the demo and tests. */
export const createMemoryDealBookStore = (): DealBookStore => new MemoryDealBookStore();
