import { COPY } from '@partner-desk/copy';
import Link from 'next/link';
import { Suspense } from 'react';
import { AppFrame } from '@/frame/app-frame';
import { CompanyLabel } from '@/frame/company-label';
import { WaitingCount } from '@/frame/waiting-count';
import { AccountMenu } from '@/ui/account-menu';
import { companyFor, currentOwner } from '@/server/runtime';
import { Skeleton } from '@/ui/loading';

/**
 * Every signed-in screen. The shell (sidebar, links, footer) is static; the session is read only inside the Suspense
 * children, for the company name and the account. A signed-out visit is sent to /sign-in by the page itself
 * (`requireOwner(path)`), which knows its own path; here a signed-out visit just shows no name.
 */
export default function SignedInLayout({ children }: LayoutProps<'/'>) {
  return (
    <AppFrame
      company={<Suspense fallback={<Skeleton className="h-4 w-28" />}><CompanyName /></Suspense>}
      user={<Suspense fallback={<Skeleton className="h-8 w-full" />}><Account /></Suspense>}
      proposalsWaiting={<Suspense fallback={null}><WaitingCount /></Suspense>}
    >
      {children}
    </AppFrame>
  );
}

async function CompanyName() {
  const session = await currentOwner();
  if (!session) return null;
  // A company has no name until Settings gives it one: until then, the line links there.
  const name = (await companyFor(session)).name;
  if (name) return <CompanyLabel name={name} />;
  return (
    <CompanyLabel>
      <Link href="/settings" className="rounded font-medium text-brand-strong underline-offset-2 outline-none hover:underline focus-visible:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-strong">
        {COPY.NAME_YOUR_COMPANY}
      </Link>
    </CompanyLabel>
  );
}

async function Account() {
  const session = await currentOwner();
  if (!session) return null;
  return <AccountMenu name={session.owner.displayName} email={session.email} />;
}
