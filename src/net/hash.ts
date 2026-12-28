// SHA-256 as hex. The browser's own version is asynchronous, but a host must decide at once
// whether a secret fits a seat, before it reads the next message.
const primes = (function* () {
  for (let n = 2; ; n++) if (!Array.from({ length: n - 2 }, (_, i) => i + 2).some((d) => n % d === 0)) yield n;
})();
const fraction = (root: number) => ((root - Math.floor(root)) * 2 ** 32) | 0;
const P = Array.from({ length: 64 }, () => primes.next().value as number);
const K = P.map((prime) => fraction(Math.cbrt(prime)));
const START = P.slice(0, 8).map((prime) => fraction(Math.sqrt(prime)));
const turn = (x: number, by: number) => (x >>> by) | (x << (32 - by));

export function sha256(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const data = new DataView(new ArrayBuffer(((bytes.length + 8) >> 6 << 6) + 64));
  bytes.forEach((byte, i) => data.setUint8(i, byte));
  data.setUint8(bytes.length, 0x80);
  data.setUint32(data.byteLength - 4, bytes.length * 8);
  const hash = [...START];
  for (let block = 0; block < data.byteLength; block += 64) {
    const w = Array.from({ length: 16 }, (_, i) => data.getInt32(block + i * 4));
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i++) {
      if (i >= 16) {
        const [x, y] = [w[i - 15], w[i - 2]];
        w[i] = (w[i - 16] + (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) + w[i - 7] + (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10))) | 0;
      }
      const t = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const u = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, (d + t) | 0, c, b, a, (t + u) | 0];
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => (hash[i] = (hash[i] + value) | 0));
  }
  return hash.map((value) => (value >>> 0).toString(16).padStart(8, "0")).join("");
}
