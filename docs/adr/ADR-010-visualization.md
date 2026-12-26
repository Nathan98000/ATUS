# ADR-010: Hand-rolled SVG charts instead of a charting library

**Status:** accepted (Phase 4)

## Context

The product needs exactly two visualizations: a yearly trend line with
confidence bands and explicitly unavailable years, and a two-group
dot-and-interval comparison. Three behaviors are *correctness requirements*,
not styling preferences:

1. an unavailable year must be a labeled gap — no connecting line, no
   interpolation, never zero (2020 under the multi-year weights is instead
   drawn from its separately requested partial-year estimate as a hollow,
   labeled point since 2026-10-22, reached by a thin dotted connector rather
   than the line itself since design review round 4, so the chart never
   presents it as an ordinary year; see the ADR-004 amendment);
2. confidence intervals must be first-class (bands, caps, tooltips) (since
   2026-12-25 only a comparison's bars show them, as whiskers: the owner
   removed the trend's band, and the page no longer asks for it);
3. every data point must be reachable by keyboard with a screen-reader
   announcement, and each chart needs a data-table alternative.

## Decision

Build the two charts as plain React SVG components (`TrendChart`,
`ComparisonChart`, ~480 lines total including interaction), with a tiny
scale/ticks helper (`chartScale.ts`, no statistics — presentation math
only).

Rejected: Recharts/visx/etc. A library would make the three requirements
*harder*: gap rendering means fighting `connectNulls` defaults and custom
segment logic anyway; CI bands and interval caps are custom layers; keyboard
interaction and live-region announcements are not provided; and the
dependency adds ~100 kB+ gzip for two chart types. With owned SVG, the gap
behavior is directly testable (unit tests assert one polyline per available
segment and no path crossing the gap; E2E asserts against the real API).

Design choices: the y-axis does not force zero (year-to-year variation is
the subject; the axis is fully labeled), unavailable years get a shaded band
labeled "<year> — no estimate" plus the API's reason in text below the
chart and in the table, and hover/keyboard share one tooltip and one
aria-live description.

## Consequences

- The 2020-gap contract is enforced by tests at three levels (pure function,
  component render, live E2E); so is the partial-year connector
  (`segmentPieces` in `chartScale.ts`, the chart's render tests, and the
  2020 E2E journey).
- Bundle stays small (whole app: 110.8 kB gzip, one chunk — no chart-library
  code splitting needed).
- A dotted line means one thing, the way to and from a partial year: a split
  trend's own dash patterns are all dashes (design review round 7).
- The home page's whole day (design review round 7) is not a third SVG: it is
  a list of thirteen links, each a name, a bar and a time in HTML, so it
  needs no pointer or keyboard code of its own and its text is the table.
- New chart types are real work rather than a config object; acceptable —
  Phase 4 needs two, and the scale helpers are reusable.
