import assert from 'node:assert/strict';
import test from 'node:test';
import { createFavorites, parseMode } from './favorites.mjs';

// A fake Navidrome: one playlist store and one starred set, with every call recorded.
function fake({ playlist = null, starred = [], mode = 'playlist' } = {}) {
  const calls = [];
  const state = { playlist, starred: [...starred] };
  const entry = (id) => ({ id, title: `t${id}` });
  async function call(endpoint, params = {}) {
    calls.push([endpoint, params]);
    switch (endpoint) {
      case 'getPlaylists':
        return { playlists: { playlist: state.playlist ? [{ id: 'p1', name: state.playlist.name }] : [] } };
      case 'getPlaylist':
        return { playlist: { entry: state.playlist.ids.map(entry) } };
      case 'createPlaylist':
        state.playlist = { name: params.name, ids: [...params.songId] };
        return {};
      case 'updatePlaylist':
        if (params.songIdToAdd) state.playlist.ids.push(...params.songIdToAdd);
        if (params.songIndexToRemove !== undefined) state.playlist.ids.splice(params.songIndexToRemove, 1);
        return {};
      case 'getStarred2':
        return { starred2: { song: state.starred.map(entry) } };
      case 'star':
        for (const id of params.id) if (!state.starred.includes(id)) state.starred.push(id);
        return {};
      case 'unstar':
        state.starred = state.starred.filter((id) => id !== params.id);
        return {};
      default:
        throw new Error(`unexpected ${endpoint}`);
    }
  }
  return { calls, state, favorites: createFavorites({ call, mode, song: (e) => ({ id: e.id, title: e.title }) }) };
}

test('JUUKU_FAVORITES: unset is the playlist, a typo stops the start', () => {
  assert.equal(parseMode(undefined), 'playlist');
  assert.equal(parseMode(''), 'playlist');
  assert.equal(parseMode(' Star '), 'star');
  assert.equal(parseMode('playlist'), 'playlist');
  assert.throws(() => parseMode('stars'), /JUUKU_FAVORITES/);
});

test('playlist mode: created on the first favorite, deduped, removed by index', async () => {
  const { favorites, state, calls } = fake();
  assert.deepEqual(await favorites.list(), { mode: 'playlist', playlistId: null, songs: [] });

  let result = await favorites.add(['a', 'b']);
  assert.equal(state.playlist.name, 'Favorites');
  assert.deepEqual(result.songs.map((s) => s.id), ['a', 'b']);

  const writes = calls.length;
  await favorites.add(['a']);
  assert.ok(!calls.slice(writes).some(([name]) => name === 'updatePlaylist'), 'a known song writes nothing');

  result = await favorites.remove('a');
  assert.deepEqual(result.songs.map((s) => s.id), ['b']);
  assert.equal(result.playlistId, 'p1');
  assert.ok(!calls.some(([name]) => /star/i.test(name)), 'playlist mode never stars');
});

test('star mode: stars and unstars, never touches a playlist', async () => {
  const { favorites, state, calls } = fake({ starred: ['x'], mode: 'star' });
  assert.deepEqual((await favorites.list()).songs.map((s) => s.id), ['x']);

  const result = await favorites.add(['y', 'x']);
  assert.deepEqual(result.songs.map((s) => s.id), ['x', 'y']);
  assert.equal(result.playlistId, null);
  assert.equal(result.mode, 'star');

  assert.deepEqual((await favorites.remove('x')).songs.map((s) => s.id), ['y']);
  assert.equal(state.playlist, null, 'no Favorites playlist was created');
  const used = new Set(calls.map(([name]) => name));
  for (const name of ['getPlaylists', 'getPlaylist', 'createPlaylist', 'updatePlaylist']) {
    assert.ok(!used.has(name), `${name} is playlist-only`);
  }
});

test('each mode reads only its own list', async () => {
  const seed = { playlist: { name: 'Favorites', ids: ['p'] }, starred: ['s'] };
  assert.deepEqual((await fake({ ...seed, mode: 'playlist' }).favorites.list()).songs.map((x) => x.id), ['p']);
  assert.deepEqual((await fake({ ...seed, mode: 'star' }).favorites.list()).songs.map((x) => x.id), ['s']);
});

test('star mode with an empty answer is an empty list', async () => {
  const favorites = createFavorites({ call: async () => ({ starred2: {} }), song: (e) => e, mode: 'star' });
  assert.deepEqual(await favorites.list(), { mode: 'star', playlistId: null, songs: [] });
});
