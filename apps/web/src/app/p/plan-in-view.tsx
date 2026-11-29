'use client';

// The plan inside the one view: the plan link's own page (`LinkMapPage`), saving through the view's server function
// (`planInViewChange`) and presenting at the view's address. A save answered with the access off takes the person to
// /p?access=off, as the register form does: their session and its cookie are gone, so the plan must not stay on screen
// with every later click saying they were signed out. `/m` keeps its own page unchanged. [builder's call] The redirect
// lives in this wrapper of the view, not in `LinkMapPage`, so the plan link's page and its tests stay as they are.
// Costs if wrong: one small client component.
import { useRouter } from 'next/navigation';
import { useCallback, type ComponentProps } from 'react';
import { LinkMapPage } from '@/maps/link-page';
import type { UndoInput } from '@/maps/remote';
import { PARTNER_PATH } from '@/server/partner-session';
import { planInViewChange } from './plan/actions';

type Props = Omit<ComponentProps<typeof LinkMapPage>, 'inView'> & { /** The view's Present address for this plan. */ presentHref: string };

export function PlanInViewPage({ presentHref, ...page }: Props) {
  const router = useRouter();
  // An Undo's `undo` goes on with its change (issue 16): typed, so an edit here can't drop it unnoticed.
  const change = useCallback(async (input: { mapId: string; change: unknown; undo?: UndoInput }) => {
    const answer = await planInViewChange(input);
    // `forbidden` from this save only ever means the person's access is off (`planInViewChange`).
    if (!answer.ok && answer.error === 'forbidden') router.replace(`${PARTNER_PATH}?access=off`);
    return answer;
  }, [router]);
  return <LinkMapPage {...page} inView={{ change, presentHref }} />;
}
