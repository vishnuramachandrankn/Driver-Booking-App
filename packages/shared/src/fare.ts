import { CITY } from './constants.ts';
import type { FareBreakdown, PricingConfig } from './types.ts';

export const DEFAULT_PRICING: PricingConfig = {
  baseFare: 399,
  baseHours: 2,
  extraPer30Min: 99,
  nightSurcharge: 150,
  nightStartHour: 22,
  nightEndHour: 6,
  commissionPct: 20,
};

/** Hour of day (0-23) in the city's local time. */
function localHour(ms: number): number {
  return new Date(ms + CITY.utcOffsetMinutes * 60_000).getUTCHours();
}

function isNightHour(hour: number, p: PricingConfig): boolean {
  return p.nightStartHour > p.nightEndHour
    ? hour >= p.nightStartHour || hour < p.nightEndHour
    : hour >= p.nightStartHour && hour < p.nightEndHour;
}

/** True if any part of [start, end] falls in night hours (checked every 15 min). */
export function overlapsNight(start: Date, end: Date, p: PricingConfig): boolean {
  const step = 15 * 60_000;
  for (let t = start.getTime(); t <= end.getTime(); t += step) {
    if (isNightHour(localHour(t), p)) return true;
  }
  return isNightHour(localHour(end.getTime()), p);
}

/**
 * Hourly fare: base fare covers the first `baseHours`; after that every started
 * 30 minutes costs `extraPer30Min`; plus a flat night surcharge.
 */
export function computeFare(p: PricingConfig, start: Date, end: Date): FareBreakdown {
  const actualMinutes = Math.max(0, Math.ceil((end.getTime() - start.getTime()) / 60_000));
  const baseMinutes = p.baseHours * 60;
  const billedMinutes = Math.max(baseMinutes, Math.ceil(actualMinutes / 30) * 30);
  const extraBlocks = (billedMinutes - baseMinutes) / 30;
  const extraAmount = extraBlocks * p.extraPer30Min;
  const nightSurcharge = overlapsNight(start, end, p) ? p.nightSurcharge : 0;
  const total = p.baseFare + extraAmount + nightSurcharge;
  const commission = Math.round((total * p.commissionPct) / 100);
  return {
    billedMinutes,
    baseFare: p.baseFare,
    extraBlocks,
    extraAmount,
    nightSurcharge,
    total,
    commission,
    driverEarning: total - commission,
  };
}

export function estimateFare(p: PricingConfig, hours: number, start = new Date()): FareBreakdown {
  return computeFare(p, start, new Date(start.getTime() + hours * 3_600_000));
}
