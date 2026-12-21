const HOUR_MS = 60 * 60 * 1000;
const MYT_OFFSET_MS = 8 * HOUR_MS;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface PayoutRunWindow {
  /** Label for the upcoming Friday payout run, e.g. "Fri 18 Dec · 8:00 pm payout run". */
  label: string;
  /** Friday 12:00 pm Malaysia time, in epoch milliseconds. */
  cutoffAt: number;
  /** Friday 8:00 pm Malaysia time, in epoch milliseconds. */
  runAt: number;
}

/**
 * The payout run that pending earnings belong to: the next Friday 8:00 pm MYT
 * run. Only earnings created on or before that run's Friday 12:00 pm MYT
 * cut-off are eligible; later earnings move to the following Friday's run.
 */
export function payoutRunWindow(nowMs: number = Date.now()): PayoutRunWindow {
  const myt = new Date(nowMs + MYT_OFFSET_MS);
  const daysUntilFriday = (5 - myt.getUTCDay() + 7) % 7;
  const friday = new Date(Date.UTC(
    myt.getUTCFullYear(),
    myt.getUTCMonth(),
    myt.getUTCDate() + daysUntilFriday
  ));
  const year = friday.getUTCFullYear();
  const month = friday.getUTCMonth();
  const day = friday.getUTCDate();
  return {
    label: `Fri ${day} ${MONTHS[month]} · 8:00 pm payout run`,
    cutoffAt: Date.UTC(year, month, day, 12) - MYT_OFFSET_MS,
    runAt: Date.UTC(year, month, day, 20) - MYT_OFFSET_MS,
  };
}

export function isPayoutDue(createdAt: number, cutoffAt: number): boolean {
  return createdAt <= cutoffAt;
}
