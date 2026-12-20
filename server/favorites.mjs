/**
 * Two ways to keep a favorite, one contract.
 *
 * `playlist` — a Navidrome playlist called `Favorites`. Other clients can see and play
 *   it, but a heart is a playlist write and the list is found by name.
 * `star`     — Navidrome's own starred flag (Subsonic `star` / `unstar` /
 *   `getStarred2`), the one its web UI and most Subsonic clients draw as a heart.
 *
 * The mode is chosen once, by the server's `JUUKU_FAVORITES` variable, and both answer
 * with `{ mode, playlistId, songs }`; `playlistId` is null for stars.
 * `call` and `song` are injected so the rules can be tested without a server.
 */
export const FAVORITES_PLAYLIST = 'Favorites';
export const MODES = ['playlist', 'star'];

/**
 * The value of `JUUKU_FAVORITES`. Unset or empty is the original behaviour; a value that
 * is not a mode throws, so a typo stops the start instead of quietly picking one.
 */
export function parseMode(value) {
  const mode = String(value ?? '').trim().toLowerCase();
  if (mode === '') return 'playlist';
  if (MODES.includes(mode)) return mode;
  throw new Error(`JUUKU_FAVORITES must be "playlist" or "star", not "${value}"`);
}

export function createFavorites({ call, song, mode = 'playlist', serialWrite = (task) => task() }) {
  async function findPlaylist() {
    const response = await call('getPlaylists');
    return (response.playlists?.playlist ?? []).find((entry) => entry.name === FAVORITES_PLAYLIST) ?? null;
  }

  async function playlistPayload() {
    const playlist = await findPlaylist();
    if (!playlist) return { playlistId: null, songs: [] };
    const response = await call('getPlaylist', { id: playlist.id });
    return { playlistId: playlist.id, songs: (response.playlist.entry ?? []).map(song) };
  }

  async function starPayload() {
    const response = await call('getStarred2');
    return { playlistId: null, songs: (response.starred2?.song ?? []).map(song) };
  }

  const payload = async () => ({ mode, ...(await (mode === 'star' ? starPayload() : playlistPayload())) });

  async function addToPlaylist(ids) {
    const { playlistId, songs: existing } = await playlistPayload();
    const known = new Set(existing.map((entry) => entry.id));
    const toAdd = ids.filter((id) => !known.has(id));
    if (toAdd.length === 0) return;
    if (!playlistId) {
      await call('createPlaylist', { name: FAVORITES_PLAYLIST, songId: toAdd }, { repeat: ['songId'] });
    } else {
      await call('updatePlaylist', { playlistId, songIdToAdd: toAdd }, { repeat: ['songIdToAdd'] });
    }
  }

  return {
    mode,
    list: payload,

    async add(ids) {
      if (mode === 'star') {
        // starring twice is harmless on Navidrome's side, so there is nothing to dedupe
        await call('star', { id: ids }, { repeat: ['id'] });
      } else {
        await addToPlaylist(ids);
      }
      return payload();
    },

    // The playlist removal is a read-then-write on an index, so two racing deletes
    // would drop a different track than the one asked for: it goes through the same
    // one-write-at-a-time chain the jukebox uses. A star is one idempotent call.
    async remove(id) {
      if (mode === 'star') {
        await call('unstar', { id });
        return payload();
      }
      return serialWrite(async () => {
        const { playlistId, songs } = await playlistPayload();
        const index = songs.findIndex((entry) => entry.id === id);
        if (playlistId && index >= 0) {
          await call('updatePlaylist', { playlistId, songIndexToRemove: index });
        }
        return payload();
      });
    },
  };
}
