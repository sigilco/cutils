// Seeded PRNG for @cutils/proptest.
//
// xorshift128+ — 20 lines, no dependencies, reproducible from a seed. The
// generator is a class (a class member can hold the state; a function-bearing
// record cannot). State is four 32-bit halves held as numbers.
//
// Why inline instead of `pure-rand`: the package must lower under scriptc
// and stay inside the cutils subset (no `BigInt`, no `Math.imul` reliance on
// 32-bit coercion quirks beyond what xorshift needs, no library dependency
// whose internals we cannot gate).

export class Rng {
  _s0: number;
  _s1: number;
  _s2: number;
  _s3: number;
  _seed: number;

  constructor(seed: number) {
    // SplitMix32-style initialization so a small seed still spreads across
    // the four words (xorshift with all-zero state is degenerate).
    let x = seed | 0;
    if (x === 0) {
      x = 0x9e3779b9;
    }
    this._seed = x >>> 0;
    this._s0 = this._mix(x);
    this._s1 = this._mix(this._s0 ^ 0x85ebca6b);
    this._s2 = this._mix(this._s1 ^ 0xc2b2ae35);
    this._s3 = this._mix(this._s2 ^ 0x27d4eb2f);
  }

  _mix(x: number): number {
    let z = (x + 0x9e3779b9) >>> 0;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad) >>> 0;
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97) >>> 0;
    return (z ^ (z >>> 15)) >>> 0;
  }

  seed(): number {
    return this._seed;
  }

  // The next 32-bit unsigned integer.
  next(): number {
    let s1 = this._s0;
    const s0 = this._s1;
    this._s0 = s0;
    s1 ^= s1 << 23;
    s1 >>>= 0;
    this._s1 = (s1 ^ s0 ^ (s0 >>> 17)) >>> 0;
    this._s2 = (this._s2 ^ this._s0) >>> 0;
    this._s3 = (this._s3 ^ this._s1) >>> 0;
    const t = (this._s2 + this._s3) >>> 0;
    this._s2 = (this._s2 ^ this._s3) >>> 0;
    this._s3 = ((this._s3 << 21) ^ (t >>> 5) ^ (t << 7)) >>> 0;
    return t >>> 0;
  }

  // A float in [0, 1).
  float(): number {
    return this.next() / 4294967296;
  }

  // An integer in [min, max] inclusive.
  int(min: number, max: number): number {
    if (max <= min) {
      return min;
    }
    const span = max - min + 1;
    return min + Math.floor(this.float() * span);
  }

  // A boolean.
  bool(): boolean {
    return (this.next() & 1) === 1;
  }

  // Picks an element of a non-empty array.
  pick<T>(items: T[]): T {
    if (items.length === 0) {
      throw new Error("proptest: pick from an empty array");
    }
    return items[this.int(0, items.length - 1)];
  }

  // Shuffles a copy of the array (Fisher-Yates).
  shuffle<T>(items: T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }
}
