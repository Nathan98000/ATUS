/**
 * The small line drawings of the activity list's tiles (the owner's choice of
 * three designs) and of the About page's diary. Decoration only: the
 * activity's name is beside each, so assistive technology is not told of them.
 */
import type { ReactNode } from 'react'

import type { ActivitySelection } from '../../api/types'

/** Drawn on a 24 by 24 grid, by a preset's name or a top-level category's code. */
const DRAWINGS: Record<string, ReactNode> = {
  // A fork and a knife.
  eating_and_drinking_bls_table: (
    <path d="M5 3v5a3 3 0 0 0 6 0V3M8 3v18M18 21V3c-2.6 1-4 4-4 8v3h4" />
  ),
  // A washing machine.
  housework: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <circle cx="12" cy="13.5" r="4.3" />
      <path d="M7.5 6.3h1M12 6.3h4.5M9.2 13.8c1.8-1.2 3.6 1 5.6-.3" />
    </>
  ),
  // An armchair.
  leisure_and_sports_bls_table: (
    <path d="M5.5 10.5V8a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v2.5M3 12.7a2 2 0 0 1 4 0V15h10v-2.3a2 2 0 0 1 4 0V18H3zM6 18v2M18 18v2" />
  ),
  // The moon.
  sleep: <path d="M20 14.6A8.4 8.4 0 1 1 9.4 4 6.9 6.9 0 0 0 20 14.6z" />,
  // A television.
  watching_tv: (
    <>
      <rect x="3" y="7" width="18" height="12" rx="2" />
      <path d="M8.5 3L12 7l3.5-4M8 22h8" />
    </>
  ),
  // A briefcase.
  work_main_and_other_jobs: (
    <>
      <rect x="3" y="8" width="18" height="12" rx="2" />
      <path d="M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13.2h18" />
    </>
  ),
  // A heart.
  '15': (
    <path d="M12 20s-7.8-4.6-7.8-10.2A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.8 2.4C19.8 15.4 12 20 12 20z" />
  ),
  // A dumbbell.
  '13': <path d="M7.5 12h9M6 6.8v10.4M3 9.4v5.2M18 6.8v10.4M21 9.4v5.2" />,
  // A grown-up and a child.
  '03': (
    <>
      <circle cx="9" cy="6.5" r="3" />
      <path d="M3.5 20v-2.3A5.5 5.5 0 0 1 9 12.2c1.4 0 2.7.5 3.7 1.4" />
      <circle cx="17" cy="13.2" r="2.2" />
      <path d="M13.2 20.5v-.7a3.8 3.8 0 0 1 7.6 0v.7" />
    </>
  ),
  // A shopping bag.
  '07': <path d="M5.2 8h13.6L20 20.5H4zM8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5" />,
  // A car (the About page's diary; no tile has it).
  '18': (
    <>
      <path d="M3 16.5v-3.2a2 2 0 0 1 1.5-1.9l1.2-.3 1.6-3.6A2.5 2.5 0 0 1 9.6 6h4.8a2.5 2.5 0 0 1 2.3 1.5l1.6 3.6 1.2.3a2 2 0 0 1 1.5 1.9v3.2zM6 11h12" />
      <circle cx="7.5" cy="16.7" r="1.8" />
      <circle cx="16.5" cy="16.7" r="1.8" />
    </>
  ),
}

/** A clock: for a preset the API adds before it has a drawing of its own. */
const CLOCK = (
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7v5l3.2 2" />
  </>
)

export function LineIcon({ className, children }: { className: string; children: ReactNode }) {
  return (
    <svg
      className={`line-icon ${className}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

export function ActivityIcon({
  activity,
  className = 'popular-option__icon',
}: {
  activity: ActivitySelection
  className?: string
}) {
  const key = activity.preset ?? activity.include?.[0] ?? ''
  return <LineIcon className={className}>{DRAWINGS[key] ?? CLOCK}</LineIcon>
}
