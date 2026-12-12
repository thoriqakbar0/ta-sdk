/** Local simulation state. Pass its clock and random source to the system under test. */
export function simulation(seed: number) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw RangeError('Expected a uint32 seed')
  let state = seed
  let elapsed = 0
  return {
    seed,
    now: () => elapsed,
    advance(ms: number) {
      if (ms < 0 || !Number.isSafeInteger(ms) || !Number.isSafeInteger(elapsed + ms)) {
        throw RangeError('Expected a safe non-negative duration in milliseconds')
      }
      elapsed += ms
      return elapsed
    },
    // Mulberry32. For repeatable test inputs only.
    random() {
      state = (state + 0x6d2b79f5) >>> 0
      let n = Math.imul(state ^ (state >>> 15), state | 1)
      n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296
    },
  }
}
