// Connecting player devices to the GM's window, peer to peer (WebRTC through
// PeerJS). The GM's window registers a short room code with the PeerJS
// signalling server; players type that code and then talk to the GM's window
// directly over the local network.
//
// GM -> player:  { type: 'welcome' } · { type: 'scene', scene, you }
//                { type: 'asset', asset } · { type: 'cue', id, clip } · { type: 'dice', html }
// player -> GM:  { type: 'hello', name } · { type: 'need', ids }
//                { type: 'move', id, x, z } · { type: 'turn', id, rot } · { type: 'sheet', id, sheet }

const PREFIX = 'rpgaid-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I

export function newRoomCode() {
  let s = '';
  const r = crypto.getRandomValues(new Uint8Array(5));
  for (const b of r) s += CODE_CHARS[b % CODE_CHARS.length];
  return s;
}

export const peerIdFor = (code) => PREFIX + code.toUpperCase();
export const cleanCode = (code) => (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// PeerJS options. ?signal=host:port (in the page address) points at your own
// PeerJS server instead of the free public one.
export function peerOptions() {
  const opts = { debug: 1 };
  const signal = new URLSearchParams(location.search).get('signal');
  if (signal) {
    const [host, port] = signal.split(':');
    Object.assign(opts, { host, port: Number(port) || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost' });
  }
  return opts;
}

export function PeerClass() {
  if (!window.peerjs?.Peer) throw new Error('The connection library did not load. Check the internet connection and reload.');
  return window.peerjs.Peer;
}
