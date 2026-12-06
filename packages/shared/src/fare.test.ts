import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFare, DEFAULT_PRICING } from './fare.ts';

// 10:00 IST = 04:30 UTC
const day = new Date('2026-12-05T04:30:00Z');
const at = (base: Date, minutes: number) => new Date(base.getTime() + minutes * 60_000);

test('short trip is billed the base hours', () => {
  const f = computeFare(DEFAULT_PRICING, day, at(day, 45));
  assert.equal(f.billedMinutes, 120);
  assert.equal(f.total, 399);
  assert.equal(f.commission, 80);
  assert.equal(f.driverEarning, 319);
});

test('extra time is billed per started 30 minutes', () => {
  const f = computeFare(DEFAULT_PRICING, day, at(day, 121));
  assert.equal(f.extraBlocks, 1);
  assert.equal(f.total, 399 + 99);
});

test('night surcharge applies when the trip runs past 22:00 IST', () => {
  const evening = new Date('2026-12-05T15:30:00Z'); // 21:00 IST
  const f = computeFare(DEFAULT_PRICING, evening, at(evening, 90));
  assert.equal(f.nightSurcharge, 150);
});

test('no night surcharge for a daytime trip', () => {
  assert.equal(computeFare(DEFAULT_PRICING, day, at(day, 180)).nightSurcharge, 0);
});
