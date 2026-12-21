/**
 * Repeat is a client-side idea in Subsonic — the protocol has no repeat mode — so juuku
 * keeps the queue looping itself. That worked only while a client was open: with the
 * phone in a pocket the queue ran out and stayed silent until the app came back and
 * noticed. The server owns it now, which needs the mode and one decision.
 */
export const REPEAT_MODES = ['off', 'all', 'one'];

/**
 * Where a finished queue should resume, or null when nothing is due. Navidrome leaves
 * `playing=false`, the last index and position 0 when the queue runs out (measured),
 * which is what separates "finished" from a manual pause — a pause keeps its position.
 */
export function repeatAtEnd(mode, state) {
  if (mode !== 'all' && mode !== 'one') return null;
  const status = state?.status;
  const entries = state?.entries ?? [];
  if (!status || status.playing || entries.length === 0) return null;
  const last = entries.length - 1;
  // only the end of the queue is an end; stopping halfway through is a stop
  if (status.currentIndex !== last) return null;
  // position 0 means the track was never started, or the queue just ran out
  if (Number(status.position ?? 0) > 2) return null;
  return mode === 'one' ? last : 0;
}

/**
 * A finished queue is a *state*, and mpv dying mid-track produces it for a moment too:
 * Navidrome can double-start a track, the extra player is quit, and the state reads
 * `playing=false, last index, position 0` for one tick — which would restart a track
 * that had just begun. Two observations in a row is the difference between an end and a
 * hiccup.
 */
export function createEndWatcher(confirmations = 2) {
  let seen = 0;
  return (index) => {
    if (index === null) {
      seen = 0;
      return null;
    }
    seen += 1;
    if (seen < confirmations) return null;
    seen = 0;
    return index;
  };
}

/**
 * Repeat-one used to be a correction made after the fact: Navidrome moved on to the next
 * track by itself, the poll noticed a second later, and a `skip` jumped back — so the
 * next song was audible for about a second. The server now restarts the track *before*
 * it ends, so the queue never advances. Navidrome reports the position in whole
 * seconds, so "before it ends" is a lead of about a second, not an exact moment.
 */
export const REPEAT_ONE_LEAD_S = 1;

/** Seconds left in the current track, or null when that cannot be known. */
export function secondsLeft(state) {
  const status = state?.status;
  const entry = state?.entries?.[status?.currentIndex];
  const duration = Number(entry?.duration);
  if (!(duration > 0)) return null;
  return duration - Number(status.position ?? 0);
}

/**
 * The index to replay now, or null. Only a playing track qualifies (a pause keeps its
 * position and must stay paused), and a track no longer than twice the lead is left
 * alone so a very short one cannot restart itself in a loop of skips.
 */
export function repeatOneDue(mode, state, lead = REPEAT_ONE_LEAD_S) {
  if (mode !== 'one' || !state?.status?.playing) return null;
  const left = secondsLeft(state);
  if (left === null) return null;
  const duration = Number(state.entries[state.status.currentIndex].duration);
  if (duration <= lead * 2) return null;
  return left <= lead ? state.status.currentIndex : null;
}

/**
 * How long to wait before polling closely: the track has `left` seconds, the fine poll
 * should start `windowS` before the end. Zero means start now.
 */
export function msUntilFinePoll(left, windowS) {
  return Math.max(0, (left - windowS) * 1000);
}
