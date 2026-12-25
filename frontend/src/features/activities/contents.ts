/**
 * Exactly what a chart's activity is made of: every activity of the survey
 * its codes select, in the survey's own groups and order. A pure reading of
 * the activities API's list, by the API's own rule: a code selects itself and
 * everything under it, less what is under an excluded one.
 *
 * Unlike the picker, which offers none, it lists the catch-all codes ("n.e.c.",
 * not elsewhere classified): their time counts too. They read "Other".
 */
import type { ActivityEntry, ActivitySelection } from '../../api/types'
import { activityName } from '../../domain/describe'
import type { PresetDefinition } from '../results/partial2020'

export interface ContentsGroup {
  code: string
  name: string
  /** Its activities, "Other" last; none for a group that is one catch-all. */
  activities: string[]
}

export interface ActivityContents {
  /** How many of the survey's activities it holds. */
  count: number
  groups: ContentsGroup[]
}

export const OTHER = 'Other'

/** "Housework, n.e.c.*": the survey's catch-all for what has no code of its own. */
const CATCH_ALL = /,?\s*\bn\.e\.c\..*$/i

/** A name inside a sentence or after "Other": "housework", but "TV". */
export function midSentence(name: string): string {
  return /^\p{Lu}{2,}\b/u.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1)
}

/**
 * What a selection holds, or null where there is nothing to list: a single
 * activity, or a preset or list that has not arrived.
 */
export function activityContents(
  selection: ActivitySelection,
  entries: readonly ActivityEntry[],
  presets: readonly PresetDefinition[],
): ActivityContents | null {
  const codes =
    selection.preset != null
      ? presets.find((preset) => preset.name === selection.preset)
      : selection
  const include = codes?.include ?? []
  const exclude = codes?.exclude ?? []
  const under = (code: string, tiers: readonly string[]) =>
    tiers.some((tier) => code.startsWith(tier))
  const names = new Map(entries.map((entry) => [entry.code, entry.name]))

  const held = new Map<string, ActivityEntry[]>()
  let count = 0
  for (const entry of entries) {
    if (entry.level !== 3 || !under(entry.code, include) || under(entry.code, exclude)) continue
    const group = entry.code.slice(0, 4)
    held.set(group, [...(held.get(group) ?? []), entry])
    count += 1
  }
  if (count < 2) return null

  const groups = [...held].map(([code, activities]): ContentsGroup => {
    const named = activities.filter((entry) => !CATCH_ALL.test(entry.name))
    // Called by its activity's name: the survey names one of these groups
    // after another category (0399).
    if (named.length === 0) {
      const kind = activityName((activities[0]?.name ?? '').replace(CATCH_ALL, ''))
      return { code, name: `${OTHER} ${midSentence(kind)}`, activities: [] }
    }
    return {
      code,
      name: activityName(names.get(code) ?? code),
      activities: [
        ...named.map((entry) => activityName(entry.name)),
        ...(named.length < activities.length ? [OTHER] : []),
      ],
    }
  })
  return { count, groups: groups.sort((a, b) => a.code.localeCompare(b.code)) }
}
