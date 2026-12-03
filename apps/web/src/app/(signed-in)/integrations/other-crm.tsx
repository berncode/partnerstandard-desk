'use client';

// On a CRM's panel while the other CRM is connected: one CRM at a time, and a way to the one that is connected.
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import type { CrmKind } from '@partner-desk/core';
import { Button } from '@/ui/button';

export function OtherCrm({ connected, onOpen }: { connected: CrmKind; onOpen: () => void }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-2">{COPY.INTEGRATION_ONE_CRM(CRM_NAMES[connected])}</p>
      <Button type="button" variant="secondary" size="sm" onClick={onOpen}>{COPY.INTEGRATION_OPEN(CRM_NAMES[connected])}</Button>
    </div>
  );
}
