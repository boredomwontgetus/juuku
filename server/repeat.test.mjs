import assert from 'node:assert/strict';
import test from 'node:test';
import { createEndWatcher, msUntilFinePoll, repeatAtEnd, repeatOneDue, secondsLeft } from './repeat.mjs';

// Repeat used to need an open client: with the phone in a pocket the queue ran out and
// stayed silent until the app came back. The server now decides, so the decision is
// where a wrong answer is audible — a queue restarted mid-track, or a stop mistaken for
// an end.

const state = ({ playing = false, index = 2, position = 0, length = 3 } = {}) => ({
  status: { playing, currentIndex: index, position },
  entries: Array.from({ length }, (_, i) => ({ id: `t${i}` })),
});

test('the end of the queue wraps when repeat is on', () => {
  assert.equal(repeatAtEnd('all', state()), 0, 'repeat-all goes back to the start');
  assert.equal(repeatAtEnd('one', state()), 2, 'repeat-one replays the last track');
});

test('a stop is not an end', () => {
  assert.equal(repeatAtEnd('all', state({ index: 1 })), null, 'stopped mid-queue is a stop');
  assert.equal(repeatAtEnd('all', state({ position: 47 })), null, 'stopped with a position is a stop');
  assert.equal(repeatAtEnd('all', state({ playing: true })), null, 'still playing, nothing due');
});

test('repeat off never restarts, and an empty queue has nothing to repeat', () => {
  assert.equal(repeatAtEnd('off', state()), null);
  assert.equal(repeatAtEnd('all', state({ length: 0, index: -1 })), null);
  assert.equal(repeatAtEnd('all', null), null);
});

// The player dying for one tick looks exactly like the queue running out. Acting on the
// first sighting restarted a track that had just begun, so an end has to be seen twice.
test('an end needs two sightings, a hiccup does not count', () => {
  const watch = createEndWatcher();
  assert.equal(watch(0), null, 'first sighting waits');
  assert.equal(watch(0), 0, 'second sighting loops');

  assert.equal(watch(0), null, 'and the count starts over');
  assert.equal(watch(null), null, 'still playing resets it');
  assert.equal(watch(0), null, 'so the next end has to be seen twice again');
  assert.equal(watch(0), 0);
});

// Repeat-one used to jump back *after* Navidrome had already started the next track, so
// the next song was audible for a poll interval. It now restarts the track before the
// end, which makes "due" the decision to get right: too early cuts the song, too late
// lets the next one in, and a pause must never be mistaken for either.
const playing = ({ position, duration = 200, index = 1, on = true } = {}) => ({
  status: { playing: on, currentIndex: index, position },
  entries: [{ id: 't0', duration: 180 }, { id: 't1', duration }, { id: 't2', duration: 180 }],
});

test('repeat-one is due only in the last second of a playing track', () => {
  assert.equal(repeatOneDue('one', playing({ position: 198 })), null, 'two seconds left is not yet');
  assert.equal(repeatOneDue('one', playing({ position: 199 })), 1, 'one second left replays the same index');
  assert.equal(repeatOneDue('one', playing({ position: 200 })), 1, 'and so does zero');
  assert.equal(repeatOneDue('one', playing({ position: 195 }), 6), 1, 'the lead can be widened');
});

test('repeat-one leaves pauses, other modes and unknown lengths alone', () => {
  assert.equal(repeatOneDue('one', playing({ position: 199, on: false })), null, 'a pause keeps its position');
  assert.equal(repeatOneDue('all', playing({ position: 199 })), null);
  assert.equal(repeatOneDue('off', playing({ position: 199 })), null);
  assert.equal(repeatOneDue('one', playing({ position: 199, duration: null })), null, 'no duration, no guess');
  assert.equal(repeatOneDue('one', null), null);
});

test('a track too short for the lead is never restarted in a loop', () => {
  assert.equal(repeatOneDue('one', playing({ position: 1, duration: 2 })), null);
  assert.equal(repeatOneDue('one', playing({ position: 3, duration: 4 })), 1, 'but one longer than twice the lead is fine');
});

test('seconds left and the start of the close poll', () => {
  assert.equal(secondsLeft(playing({ position: 50 })), 150);
  assert.equal(secondsLeft(playing({ position: 50, duration: null })), null);
  assert.equal(msUntilFinePoll(150, 3), 147_000, 'wait until three seconds before the end');
  assert.equal(msUntilFinePoll(2, 3), 0, 'already inside the window: poll now');
});
