// Talking between windows of the app on the same computer (the GM window and
// TV windows), using a BroadcastChannel. Messages:
//   { type: 'hello' }                       a TV window opened and wants the table
//   { type: 'scene', scene }                the whole table (TableState.toJSON())
//   { type: 'library' }                     imported assets changed
//   { type: 'cue', id, clip }               play an animation once on a piece
//   { type: 'dice', html }                  show a dice result

const NAME = 'rpgaid-table';

export function openLink(onMessage) {
  if (!('BroadcastChannel' in window)) return { send() {}, available: false };
  const ch = new BroadcastChannel(NAME);
  ch.onmessage = (e) => onMessage?.(e.data || {});
  return {
    available: true,
    send(msg) {
      try { ch.postMessage(msg); } catch (err) { console.warn('Could not reach the other windows:', err); }
    },
  };
}
