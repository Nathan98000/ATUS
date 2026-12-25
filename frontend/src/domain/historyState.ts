/** What a chart's page carries in its browser-history entry. */
export interface ChartHistoryState {
  /** Its link was written with settings the site no longer uses (review round 6). */
  resettled?: boolean
  /**
   * "Update chart" opened it. With the controls `beside` the chart the focus
   * stays on them, for the next change; with the controls `below` it, the
   * page goes up to the chart (review round 7).
   */
  updated?: 'beside' | 'below'
}
