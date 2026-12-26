const pad = (part: number) => String(part).padStart(2, '0');

/** Names a moment by its time, and by its day too when that was not today. */
export const nameTime = (moment: number, now: number): string => {
  const at = new Date(moment);
  const time = pad(at.getHours()) + ':' + pad(at.getMinutes());

  if (at.toDateString() === new Date(now).toDateString()) {
    return time;
  }

  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + time;
};
