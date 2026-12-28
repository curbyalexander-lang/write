// Days are keyed as YYYY-MM-DD in the writer's own time zone.

export function dayKey(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function dateOf(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

export function shiftDay(key, by) {
  const date = dateOf(key);
  date.setDate(date.getDate() + by);
  return dayKey(date);
}

export const emptyDay = { seconds: 0, words: 0, longestStretch: 0 };

export function goalsMet(day) {
  if (!day) return false;
  const minutes = day.goalMinutes ?? 0;
  const words = day.goalWords ?? 0;
  if (minutes === 0 && words === 0) return false;
  return day.seconds >= minutes * 60 && day.words >= words;
}

// Days in a row with goals met. Today only breaks the streak once it is over.
export function currentStreak(days, today) {
  let key = goalsMet(days[today]) ? today : shiftDay(today, -1);
  let streak = 0;
  while (goalsMet(days[key])) {
    streak += 1;
    key = shiftDay(key, -1);
  }
  return streak;
}

export function dailySeries(days, today, length) {
  return Array.from({ length }, (_, index) => {
    const key = shiftDay(today, index - length + 1);
    return { key, ...emptyDay, ...days[key] };
  });
}

export function monthlySeries(days, today) {
  const now = dateOf(today);
  const months = Array.from({ length: 12 }, (_, index) => {
    const first = new Date(now.getFullYear(), now.getMonth() - 11 + index, 1, 12);
    return { key: dayKey(first).slice(0, 7), ...emptyDay, daysMet: 0 };
  });
  const byKey = new Map(months.map((month) => [month.key, month]));
  for (const [key, day] of Object.entries(days)) {
    const month = byKey.get(key.slice(0, 7));
    if (!month) continue;
    month.seconds += day.seconds ?? 0;
    month.words += day.words ?? 0;
    month.longestStretch = Math.max(month.longestStretch, day.longestStretch ?? 0);
    if (goalsMet(day)) month.daysMet += 1;
  }
  return months;
}

export function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  const hours = Math.floor(minutes / 60).toLocaleString();
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}
