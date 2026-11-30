import { applyDealChange, applyDealChanges, type DealBook, type DealBookChange } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { exclusiveKey, MemoryFileLock, type ExclusiveScope } from '../serialize';
import type { CreatedFile, DealBookStore, FileRef, OwnerContext, StoreError } from '../types';
import { MemoryFileStore } from './file-store';

class MemoryDealBookStore extends MemoryFileStore<DealBook, DealBookChange> implements DealBookStore {
  /** The in-process lock of `exclusive`: the commands' tests use this store unwrapped and still meet it. */
  private readonly lock: MemoryFileLock;

  constructor(options: { lockWaitMs?: number }) {
    super({ apply: applyDealChange, applyMany: applyDealChanges });
    this.lock = new MemoryFileLock(options.lockWaitMs === undefined ? {} : { waitMs: options.lockWaitMs });
  }

  async create(_owner: OwnerContext, companyId: string): Promise<CreatedFile> {
    return this.put({ companyId, deals: [], registrations: [], dealFlows: [], crm: [] });
  }

  /** As `serializeApplies` gives it: one `work` at a time per file and scope; not had within the wait, `unavailable`. */
  async exclusive<R>(ref: FileRef, scope: ExclusiveScope, work: () => Promise<R>): Promise<R | StoreError> {
    const release = await this.lock.acquire(exclusiveKey(ref.fileId, scope));
    if (!release) return { ok: false, error: 'unavailable', message: COPY.BUSY_MESSAGE };
    try {
      return await work();
    } finally {
      await release();
    }
  }
}

/** A Deals store in memory: for development, the demo and tests. `lockWaitMs`: how long `exclusive` waits (10 seconds). */
export const createMemoryDealBookStore = (options: { lockWaitMs?: number } = {}): DealBookStore => new MemoryDealBookStore(options);
