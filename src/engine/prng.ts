/**
 * Deterministic Mulberry32 PRNG + Gaussian (Box-Muller) utilities.
 * Guarantees byte-identical procedural stimuli for any (mode, category, theta, seed).
 */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeed(...parts: Array<string | number>): number {
  let h = 2166136261 >>> 0
  for (const part of parts) {
    const s = String(part)
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    h ^= 0xff
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

export class SeededRng {
  private readonly rand: () => number
  private spareGaussian: number | null = null

  constructor(seed: number) {
    this.rand = mulberry32(seed >>> 0)
  }

  /** Uniform float in [0, 1) */
  next(): number {
    return this.rand()
  }

  /** Uniform float in [min, max) */
  range(min: number, max: number): number {
    return min + this.next() * (max - min)
  }

  /** Uniform integer in [min, max] inclusive */
  int(min: number, max: number): number {
    const lo = Math.ceil(min)
    const hi = Math.floor(max)
    return lo + Math.floor(this.next() * (hi - lo + 1))
  }

  /** Boolean with probability p of true */
  chance(p: number): boolean {
    return this.next() < p
  }

  /** Random sign: -1 or +1 */
  sign(): -1 | 1 {
    return this.next() < 0.5 ? -1 : 1
  }

  /** Pick one element from a non-empty readonly array */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('Cannot pick from empty array')
    }
    return items[Math.floor(this.next() * items.length)]!
  }

  /** Return a deterministically shuffled shallow copy */
  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1))
      const tmp = copy[i]!
      copy[i] = copy[j]!
      copy[j] = tmp
    }
    return copy
  }

  /** Standard normal (or N(mean, sd)) via Box-Muller transform */
  normal(mean = 0, sd = 1): number {
    if (this.spareGaussian !== null) {
      const val = this.spareGaussian
      this.spareGaussian = null
      return mean + val * sd
    }
    let u = 0
    let v = 0
    while (u <= 1e-12) u = this.next()
    while (v <= 1e-12) v = this.next()
    const mag = Math.sqrt(-2.0 * Math.log(u))
    const z0 = mag * Math.cos(2.0 * Math.PI * v)
    const z1 = mag * Math.sin(2.0 * Math.PI * v)
    this.spareGaussian = z1
    return mean + z0 * sd
  }
}

/** Generate a fresh uint32 runtime seed */
export function makeRuntimeSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return buf[0]! >>> 0
  }
  return ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)
}
