/**
 * The small print under a result's chart: what the shading or thin lines are
 * ("95% CI"), any note about this chart (2020, a missing year, what a link's
 * labels stand for), what the groups and the statistic cover, how many people
 * are behind the figures, and where the numbers come from, with the graph's
 * credit. As short as it can be (the owner's choice): the About page explains
 * the interval, 2020 and the scale.
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { confidenceIntervalName, formatConfidenceLevel } from '../../utils/format'

interface ChartFootnoteProps {
  /** How the chart draws each estimate's confidence interval, if it does. */
  range?: { mark: 'band' | 'whisker'; level: number | null }
  notes?: readonly ReactNode[]
  /**
   * What the groups and the statistic cover (`coverageNotes`):
   * one short line, since a phone's small print is long enough already.
   */
  coverage?: readonly string[]
  /**
   * How many people are behind the figures (`sampleNote`), e.g. "Based on
   * 6,146 people's diaries." Its own line: the source line reads exactly as
   * the owner wrote it (review round 6).
   */
  sample?: string
}

export function ChartFootnote({
  range,
  notes = [],
  coverage = [],
  sample,
}: ChartFootnoteProps) {
  return (
    <div className="chart-footnote">
      {range ? (
        <p className="chart-key">
          <span
            className={`chart-key__swatch chart-key__swatch--${range.mark}`}
            aria-hidden="true"
          />
          {range.level != null
            ? `${formatConfidenceLevel(range.level)} CI`
            : confidenceIntervalName(null, true)}
        </p>
      ) : null}
      {notes.map((note, index) => (
        <p key={index}>{note}</p>
      ))}
      {coverage.length > 0 ? <p data-testid="coverage-note">{coverage.join(' ')}</p> : null}
      {sample ? <p>{sample}</p> : null}
      <SourceLine />
    </div>
  )
}

/**
 * A link to the About page's plain explanation of the interval (review
 * round 6), under a single figure's own: "What does 95% mean?".
 */
export function IntervalHelp({ level }: { level: number | null | undefined }) {
  return (
    <Link to="/about#how-sure">
      {level != null
        ? `What does ${formatConfidenceLevel(level)} mean?`
        : 'What is a confidence interval?'}
    </Link>
  )
}

/**
 * Where the numbers come from and who made the graph, on one line, exactly
 * as the owner wrote it; "X: @NathanDNguyen" never breaks across lines.
 */
export function SourceLine({ className }: { className?: string }) {
  return (
    <p className={className ?? 'chart-source'}>
      Source: American Time Use Survey, U.S. Bureau of Labor Statistics. Graph by Nathan Nguyen
      ·{' '}
      <span className="chart-source__handle">
        X:{' '}
        <a href="https://x.com/NathanDNguyen" rel="noreferrer">
          @NathanDNguyen
        </a>
      </span>
    </p>
  )
}
