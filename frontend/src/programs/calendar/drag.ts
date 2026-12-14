const DAY = 24 * 60;

const snapTo = (minutes: number, snap: number) => Math.round(minutes / snap) * snap;

const dayStart = (date: Date, addDays: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + addDays);

const atMinute = (day: Date, minutes: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);

export function dropTimes(input: {
  start: Date;
  end: Date;
  mode: 'move' | 'resize';
  deltaMinutes: number;
  deltaDays: number;
  snap?: number;
}): { start: Date; end: Date } {
  const { start, end, mode, deltaMinutes, deltaDays, snap = 15 } = input;
  const startMinutes = start.getHours() * 60 + start.getMinutes();

  if (mode === 'resize') {
    const day = dayStart(start, 0);
    const endMinutes = Math.round((end.getTime() - day.getTime()) / 60_000);
    const next = Math.min(DAY, Math.max(startMinutes + snap, snapTo(endMinutes + deltaMinutes, snap)));
    return { start, end: atMinute(day, next) };
  }

  const duration = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
  const room = Math.max(0, DAY - duration);
  const nextStart = Math.min(room, Math.max(0, snapTo(startMinutes + deltaMinutes, snap)));
  const day = dayStart(start, deltaDays);
  return { start: atMinute(day, nextStart), end: atMinute(day, nextStart + duration) };
}
