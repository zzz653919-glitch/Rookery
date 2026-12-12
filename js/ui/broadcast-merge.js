// Which of two copies of a broadcast game is newer (no DOM: shared by the live board and the tests).
// is `next` newer than `cur`? Mateo games carry a version that grows with every change; feed games only grow by moves
// (or get a result), so an answer that arrives late with fewer moves is dropped.
export function isNewer(cur, next) {
  if (!cur) return true;
  if (next.source === 'mateo') return next.version > cur.version;
  if (next.plies !== cur.plies) return next.plies > cur.plies;
  return next.result !== cur.result || next.sans[next.sans.length - 1] !== cur.sans[cur.sans.length - 1] || next.clocks.w !== cur.clocks.w || next.clocks.b !== cur.clocks.b;
}
