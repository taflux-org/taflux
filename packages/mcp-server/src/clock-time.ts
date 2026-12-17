/** Milliseconds from `now` to the next «HH:MM» in the local time zone. */
export function msUntil(at: string, now: Date): number {
  const [h, m] = at.split(":").map(Number) as [number, number];
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}
