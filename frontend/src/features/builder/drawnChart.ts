/**
 * The chart on screen, as its link says it, and the controls' working copy
 * of it: opening a link sets the controls to its chart, and comparing the
 * two says whether the controls hold changes the chart does not show yet.
 */
import type { AnalysisRequest, Operation, PopulationDimension } from '../../api/types'
import type { SplitSelection } from '../../domain/urlSpec'
import { stableStringify } from '../../utils/stableStringify'
import {
  choiceDimensions,
  choiceLabels,
  compareChoices,
  deriveCompareBy,
  resolveSplit,
} from '../population/compareGroups'
import { stableActivity, type PresetDefinition } from '../results/partial2020'
import { fromRequest, toRequest, type BuilderState } from './state'

export interface DrawnChart {
  operation: Operation
  spec: AnalysisRequest
  split: SplitSelection | null
}

/**
 * The controls for a chart, everything it sets visible in them: a split by
 * its groups, and a comparison as a simple "Compare by" when its groups are
 * exactly one choice and its shared filters leave that choice alone.
 */
export function controlsFor(
  { operation, spec, split }: DrawnChart,
  availableYears: readonly number[],
  dimensions: readonly PopulationDimension[],
): BuilderState {
  const state = fromRequest(operation, spec, availableYears)
  if (split !== null) {
    const resolved = resolveSplit(dimensions, split)
    // A split this release does not offer has no chart either: the page says so.
    if (resolved === null) return state
    return {
      ...state,
      splitBy: resolved.choice.by,
      splitGroups: resolved.options.map((option) => option.key),
    }
  }
  if (operation !== 'compare') return state
  const choices = compareChoices(dimensions)
  const compareBy = deriveCompareBy(choices, state)
  const shared = state.population as Record<string, unknown>
  if (choiceDimensions(compareBy).some((name) => shared[name] != null)) return state
  return { ...state, ...choiceLabels(choices, compareBy, state), compareBy }
}

/**
 * The chart the controls ask for. An activity that is exactly a preset is
 * sent as that preset, however the link it came from named it, so the
 * static snapshot answers it.
 */
export function chartFor(
  state: BuilderState,
  availableYears: readonly number[],
  presets: readonly PresetDefinition[],
): DrawnChart {
  const request = toRequest(state, availableYears)
  return {
    operation: state.operation,
    spec: { ...request, activity: stableActivity(request.activity, presets) },
    split:
      state.operation === 'trend' && state.splitBy !== null
        ? { by: state.splitBy, groups: state.splitGroups }
        : null,
  }
}

/** Whether the controls ask for another chart than the one drawn. */
export function asksForAnother(
  state: BuilderState,
  drawn: DrawnChart,
  availableYears: readonly number[],
  dimensions: readonly PopulationDimension[],
  presets: readonly PresetDefinition[],
): boolean {
  const shown = chartFor(
    controlsFor(drawn, availableYears, dimensions),
    availableYears,
    presets,
  )
  // The years as drawn: the controls fill in the ones a link's trend skips.
  const years = [...new Set(drawn.spec.years)].sort((a, b) => a - b)
  return (
    stableStringify(chartFor(state, availableYears, presets)) !==
    stableStringify({ ...shown, spec: { ...shown.spec, years } })
  )
}
