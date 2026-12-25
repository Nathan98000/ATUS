/**
 * What the activities people pick most cover, in a few everyday words
 * (review round 7: "Includes interior cleaning; laundry; sewing, repairing,
 * and maintaining textiles; and 1 more" read like a codebook). Presentation
 * only, checked against the survey's activity list: presets by name, and the
 * survey's top-level categories by code. Anything else says what the list
 * itself holds (`includedList`).
 */
const PRESETS: Record<string, string> = {
  eating_and_drinking: 'Meals, snacks and drinks',
  eating_and_drinking_bls_table: 'Meals, snacks and drinks, and trips for them',
  household_activities_bls_table: 'Housework, cooking, yard, pets, repairs, and trips for them',
  housework: 'Cleaning, laundry, mending, putting things away',
  leisure_and_sports_bls_table: 'TV, friends, reading, games, sports, and trips for them',
  sleep: 'Nights, naps and lying awake',
  watching_tv: 'TV and movies, but not at the cinema',
  work_main_and_other_jobs: 'Main job and any others, without the commute',
  work_related_bls_table: 'Any job, job hunting and the commute',
}

const CATEGORIES: Record<string, string> = {
  '01': 'Sleeping, washing, dressing and looking after your health',
  '02': 'Housework, cooking, yard, pets, repairs and paperwork',
  '03': 'Children and adults you live with',
  '04': 'Children and adults you do not live with',
  '05': 'Any job, and looking for one',
  '06': 'Classes, homework and school clubs',
  '07': 'Groceries, gas, takeout and other shopping',
  '08': 'Doctors, banks, haircuts, paid childcare, vets',
  '09': 'Hired cleaning, repairs, yard work and car service',
  '10': 'Voting, licenses, taxes, police and social services',
  '11': 'Meals, snacks and drinks',
  '12': 'TV, friends, reading, games, hobbies and going out',
  '13': 'Playing, working out, and watching live games',
  '14': 'Services, prayer and religious classes',
  '15': 'Unpaid work for an organization',
  '16': 'With family, friends, businesses and others',
  '18': 'Every trip, whatever it is for',
}

/** A preset's or a top-level category's few words, or '' for anything else. */
export function plainWords(choice: { preset?: string | null; code?: string }): string {
  if (choice.preset != null) return PRESETS[choice.preset] ?? ''
  return choice.code === undefined ? '' : (CATEGORIES[choice.code] ?? '')
}
