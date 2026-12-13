// Scheduling: the learning ladder, review intervals, skill strength, unit unlocking.
// Pure functions (state in, state out). No DOM, no storage.
// Practice modes (what a session contains) live in modes.js and build on the helpers here.
//
// Ladder (per sentence):
//   lvl 0  multiple choice (English -> Latin, or Latin -> English)
//   lvl 1  fill in the blank
//   lvl 2  write the whole sentence
// A correct answer climbs one level (the next appearance comes later in the same session).
// A correct answer at level 2 moves the sentence into spaced review (box 1..10, one day up to a year).
// A wrong answer drops one level and cuts the box (at least in half, so a lapsed long interval comes back soon).

export const DAY = 86400000;
export const INTERVAL_DAYS = [0, 1, 2, 4, 8, 16, 32, 64, 120, 240, 365];
export const STRONG_BOX = 3;      // box at/above which a sentence counts as "known"
export const UNLOCK_RATIO = 0.8;  // share of previous unit that must be introduced
export const REVIEW_LIMIT = 20;   // reviews in one session, unless the setting says otherwise
export const PILE_UP = 3;         // this many sessions' worth of due reviews stops new material

/**
 * How much of the usual new material a session gets, given how many reviews are waiting: all of it when they fit in
 * one session, half while there is a moderate backlog, none only when it has really piled up. (Never stopping new
 * material for a small backlog matters once there are thousands of items in review.)
 */
export function newShare(dueCount, limit = REVIEW_LIMIT) {
  if (dueCount <= limit) return 1;
  return dueCount <= limit * PILE_UP ? 0.5 : 0;
}

/** A per-session count of new things, scaled by newShare (at least one while any is allowed). */
export const scaleNew = (count, share) => (share && count ? Math.max(1, Math.round(count * share)) : 0);

export function newItemState() {
  return { lvl: 0, box: 0, due: 0, intro: false, seen: 0, ok: 0, bad: 0, last: 0, upd: 0 };
}

export function applyResult(st, result, now) {
  if (result === 'close') return { ...st, intro: true };
  const s = { ...st, intro: true, seen: st.seen + 1, last: now };
  if (result === 'correct') {
    s.ok = st.ok + 1;
    if (st.lvl < 2) {
      s.lvl = st.lvl + 1;
      s.due = now;
    } else {
      s.box = Math.min(st.box + 1, INTERVAL_DAYS.length - 1);
      s.due = now + INTERVAL_DAYS[s.box] * DAY;
    }
  } else {
    s.bad = st.bad + 1;
    s.lvl = Math.max(0, st.lvl - 1);
    s.box = Math.max(0, Math.min(st.box - 2, Math.floor(st.box / 2)));
    s.due = now;
  }
  return s;
}

export function strength(skill) {
  if (!skill || !skill.r || !skill.r.length) return null;
  return skill.r.reduce((a, b) => a + b, 0) / skill.r.length;
}

export function exerciseTypeFor(lvl, rng = Math.random, noL2E = false) {
  if (lvl <= 0) return noL2E || rng() < 0.5 ? 'mc_e2l' : 'mc_l2e';
  if (lvl === 1) return 'fill';
  return 'write';
}

export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function makeEntry(itemId, lvl, learn, kind, rng = Math.random, item = null) {
  return { itemId, lvl, learn, kind, type: exerciseTypeFor(lvl, rng, !!(item?.q || item?.form)) };
}

/** Share (0..1) of a list of items that the learner has met. */
export function introducedShare(items, itemStates) {
  if (!items.length) return 1;
  return items.filter((it) => itemStates[it.id]?.intro).length / items.length;
}

/**
 * Is unit number `ui` of a pack unlocked, given item states?
 * The first unit of a pack opens at once, unless the pack names a unit of another track that must come first
 * (`requires` in pack.json, resolved to `pack.gate` when the content is loaded).
 */
export function unitUnlocked(pack, ui, itemStates) {
  if (pack.open) return true;   // a track marked "open": true (the word list) has no lock; it is browsed, not walked through
  if (ui === 0) return !pack.gate || introducedShare(pack.gate.unit.items, itemStates) >= UNLOCK_RATIO;
  return introducedShare(pack.units[ui - 1].items, itemStates) >= UNLOCK_RATIO;
}

/** How many more items of `unit` must be met before the share required to unlock what follows it. */
export function toUnlock(unit, itemStates) {
  const need = Math.ceil(unit.items.length * UNLOCK_RATIO);
  const have = unit.items.filter((it) => itemStates[it.id]?.intro).length;
  return { need, have, left: Math.max(0, need - have) };
}

/**
 * What blocks a locked unit and what to do about it: { text, packId, unitId, left }.
 * `text` is a full sentence for the learner ("Meet 3 more sentences in “Latin only” ..."); the other fields let the
 * screen offer a button that goes straight to the blocking unit.
 */
export function lockInfo(pack, ui, itemStates, packs = []) {
  const blocker = ui === 0 ? pack.gate?.unit : pack.units[ui - 1];
  if (!blocker) return null;
  const owner = ui === 0 ? packs.find((p) => p.id === pack.gate.pack || p.id === pack.requires?.pack) : pack;
  const { left } = toUnlock(blocker, itemStates);
  const blockerUi = owner ? owner.units.findIndex((u) => u.id === blocker.id) : -1;
  const where = ui === 0 ? ` (${pack.gate.packName})` : '';
  return {
    text: `Meet ${left} more sentence${left === 1 ? '' : 's'} in “${blocker.title}”${where} to unlock this.`,
    packId: owner?.id ?? pack.requires?.pack ?? pack.id,
    unitId: blocker.id,
    left,
    // can the blocking lesson be opened right now? (If it is locked too, the screen just explains.)
    open: !!owner && blockerUi >= 0 && unitUnlocked(owner, blockerUi, itemStates),
  };
}

/** What to tell the learner when a unit is locked. */
export function lockReason(pack, ui, itemStates = {}, packs = []) {
  return lockInfo(pack, ui, itemStates, packs)?.text ?? 'Not available yet';
}

/** Per-pack / per-unit progress numbers for the UI. */
export function summarize(content, itemStates, now) {
  return content.packs.map((pack) => ({
    pack,
    units: pack.units.map((unit, ui) => {
      const total = unit.items.length;
      const sts = unit.items.map((it) => itemStates[it.id]);
      return {
        unit,
        total,
        introduced: sts.filter((s) => s?.intro).length,
        strong: sts.filter((s) => s && s.box >= STRONG_BOX).length,
        due: sts.filter((s) => s?.intro && s.due <= now).length,
        unlocked: unitUnlocked(pack, ui, itemStates),
        lock: unitUnlocked(pack, ui, itemStates) ? null : lockInfo(pack, ui, itemStates, content.packs),
      };
    }),
  }));
}

export function dueItems(items, itemStates, now) {
  return items
    .filter((it) => itemStates[it.id]?.intro && itemStates[it.id].due <= now)
    .sort((a, b) => itemStates[a.id].due - itemStates[b.id].due);
}

export function newItems(pack, itemStates, limit, onlyUnit) {
  const out = [];
  for (let ui = 0; ui < pack.units.length && out.length < limit; ui++) {
    if (onlyUnit && pack.units[ui].id !== onlyUnit) continue;
    if (!unitUnlocked(pack, ui, itemStates)) break;
    for (const it of pack.units[ui].items) {
      if (!itemStates[it.id]?.intro) out.push(it);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function countKinds(queue) {
  return {
    review: queue.filter((e) => e.kind === 'review').length,
    fresh: queue.filter((e) => e.kind === 'new').length,
    practice: queue.filter((e) => e.kind === 'practice').length,
  };
}
