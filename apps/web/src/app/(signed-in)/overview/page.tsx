import { COPY } from '@partner-desk/copy';
import { Suspense } from 'react';
import { requireOwner } from '@/server/runtime';

export const metadata = { title: COPY.NAV_OVERVIEW };

const PATH = '/overview';

/** Signed in, or off to sign in: the session is read only inside the Suspense child, so the page stays a static shell. */
async function SignedIn() {
  await requireOwner(PATH);
  return null;
}

/**
 * The Overview, Strategy's first page: all the company's partners at once. Its heading and line only for now, so the
 * switch in the sidebar never leads to a missing page; its blocks come with the Overview's read.
 */
export default function OverviewPage() {
  return (
    <div className="grid gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{COPY.NAV_OVERVIEW}</h1>
        <p className="mt-1 text-sm text-ink-3">{COPY.OVERVIEW_SUBTITLE}</p>
      </div>
      <Suspense fallback={null}>
        <SignedIn />
      </Suspense>
    </div>
  );
}
