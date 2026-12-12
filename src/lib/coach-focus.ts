export const coachFocusValues = ['progress', 'priorities', 'results', 'workload'] as const;
export type CoachFocus = typeof coachFocusValues[number];

export const coachFocusLabels: Record<CoachFocus, string> = {
  progress: 'Bu hafta nasıl ilerledim?',
  priorities: 'Hangi konuya öncelik vermeliyim?',
  results: 'Sınav sonuçlarım ne söylüyor?',
  workload: 'Programımı nasıl dengelerim?',
};

export function isCoachFocus(value: unknown): value is CoachFocus {
  return coachFocusValues.some(focus => focus === value);
}
