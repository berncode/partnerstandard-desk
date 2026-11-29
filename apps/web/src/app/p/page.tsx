// The partner's side: a person with a personal link. Outside the app's frame: no sidebar, no Google sign-in.
import { COPY } from '@partner-desk/copy';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LinkFrame } from '../c/link-frame';
import { PartnerPageBody } from './page-body';

export const metadata: Metadata = { title: COPY.PARTNER_PAGE_TITLE, robots: { index: false, follow: false } };

export default function PartnerPage(props: PageProps<'/p'>) {
  return (
    <LinkFrame wide>
      <Suspense fallback={<div className="h-48" aria-busy="true" />}>
        <PartnerPageBody searchParams={props.searchParams} />
      </Suspense>
    </LinkFrame>
  );
}
