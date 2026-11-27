// One business case in the one view, by its id (never a token), as its share link shows it. Outside the app's frame: no
// sidebar, no Google sign-in.
import { COPY } from '@partner-desk/copy';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LinkFrame } from '../../../c/link-frame';
import { CaseOfId } from '../../cases-body';
import { KindPage } from '../../kinds';

// The title names the PDF the browser saves, as the share link's page does.
export const metadata: Metadata = { title: COPY.CASE_SHARE_TITLE, robots: { index: false, follow: false } };

export default function PartnerCaseOfIdPage({ params }: PageProps<'/p/cases/[caseId]'>) {
  return (
    <LinkFrame wide>
      <Suspense fallback={<div className="h-48" aria-busy="true" />}>
        {/* The address is read inside the Suspense child (cache components), with the person's own read. */}
        <KindPage kind="cases" body={async ({ read }) => CaseOfId({ read, caseId: (await params).caseId })} />
      </Suspense>
    </LinkFrame>
  );
}
