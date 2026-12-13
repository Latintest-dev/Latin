// Long-term scheduling: intervals reach a year, lapses come back soon, and reviews never silently stall progress.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyResult, newItemState, newShare, scaleNew, INTERVAL_DAYS, DAY } from '../js/core/scheduler.js';

const at = 1_700_000_000_000;

test('a sentence that is always right ends up reviewed about once a year', () => {
  let s = newItemState();
  let now = at;
  for (let i = 0; i < 20; i++) { s = applyResult(s, 'correct', now); now = Math.max(now, s.due); }
  assert.equal(s.box, INTERVAL_DAYS.length - 1);
  assert.equal(s.due - s.last, 365 * DAY);
});

test('a miss at any box cuts it at least in half', () => {
  for (let box = 0; box < INTERVAL_DAYS.length; box++) {
    const s = applyResult({ ...newItemState(), lvl: 2, box }, 'wrong', at);
    assert.ok(s.box <= Math.floor(box / 2) && s.box >= 0, `box ${box} -> ${s.box}`);
    assert.equal(s.due, at);
  }
});

test('progress saved by v0.9 (box 6, the old maximum) simply keeps climbing', () => {
  const s = applyResult({ ...newItemState(), lvl: 2, box: 6, intro: true }, 'correct', at);
  assert.equal(s.box, 7);
  assert.equal(s.due, at + 64 * DAY);
});

test('new material slows with a backlog and stops only for a pile-up', () => {
  assert.equal(newShare(20, 20), 1);
  assert.equal(newShare(21, 20), 0.5);
  assert.equal(newShare(60, 20), 0.5);
  assert.equal(newShare(61, 20), 0);
  assert.equal(scaleNew(1, 0.5), 1);
  assert.equal(scaleNew(0, 1), 0);
  assert.equal(scaleNew(6, 0), 0);
});

test('after a preposition a dative/ablative form is explained as the ablative', async () => {
  const { checkText } = await import('../js/engine/checker.js');
  const { loadFromDisk } = await import('../tools/validate.mjs');
  const { index } = await loadFromDisk();
  const r = checkText(['Canis in hortō dormit.'], 'canis in hortum dormit', {}, index);
  assert.match(r.diag[0].msg, /you need ablative singular/);
  assert.deepEqual(r.tags, ['case:acc>abl']);
  const bare = checkText(['Puerō librum dat.'], 'puerum librum dat', {}, index);
  assert.match(bare.diag[0].msg, /dative singular or ablative singular/);
});
