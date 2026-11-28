import type { RiderPolicy } from './types';

/** The policies of an automatic rider, in the order the chip cycles them. */
export const RIDER_POLICIES: readonly RiderPolicy[] = ['smart', 'always', 'off'];
export const POLICY_LABEL: Record<RiderPolicy, string> = { smart: 'Smart', always: 'Always', off: 'Off' };

/** The next policy when the chip is clicked: Smart, Always, Off, and round again. */
export function nextRiderPolicy(p: RiderPolicy): RiderPolicy {
  return RIDER_POLICIES[(RIDER_POLICIES.indexOf(p) + 1) % RIDER_POLICIES.length] as RiderPolicy;
}
