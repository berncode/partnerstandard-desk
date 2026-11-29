'use client';

// Rows of the Deals or the Partners file the deals screens can't read: the market's note, with the file's own title.
import type { RowIssue } from '@partner-desk/storage';
import { describeIssue } from '@/market/market-model';
import { NeedsAttention } from '@/market/needs-attention';

/** Nothing when there is no issue. An issue names a tab and a row, never a deal, so it is said once for the file. */
export function SheetIssues({ title, issues }: { title: string; issues: readonly RowIssue[] }) {
  return <NeedsAttention title={title} items={issues.map(describeIssue)} />;
}
