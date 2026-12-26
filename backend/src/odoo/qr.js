// QR code (byte mode, error correction level L, versions 1-40) as a matrix of
// booleans. Needed for the QR code every e-invoice prints.
const PER = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];
const rawModules = (v) => { let r = (16 * v + 128) * v + 64; if (v >= 2) { const a = Math.floor(v / 7) + 2; r -= (25 * a - 10) * a - 55; if (v >= 7) r -= 36; } return r; };
const dataWords = (v) => Math.floor(rawModules(v) / 8) - PER[v] * BLOCKS[v];
const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i -= 1) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z & 0xff; };
const divisor = (deg) => { const r = Array(deg - 1).fill(0).concat(1); let root = 1; for (let i = 0; i < deg; i += 1) { for (let j = 0; j < deg; j += 1) { r[j] = mul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; } root = mul(root, 2); } return r; };
const remainder = (data, div) => { const r = div.map(() => 0); for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); } return r; };
const alignment = (v) => { if (v === 1) return []; const k = Math.floor(v / 7) + 2; const step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (k * 2 - 2)) * 2; const out = [6]; for (let p = v * 4 + 10; out.length < k; p -= step) out.splice(1, 0, p); return out; };
const MASK = [(x, y) => (x + y) % 2 === 0];

const qr = (text) => {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  let v = 1;
  while (v <= 40 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > dataWords(v) * 8) v += 1;
  if (v > 40) throw Object.assign(new Error('The text is too long for a QR code.'), { statusCode: 422 });
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));
  const cap = dataWords(v) * 8;
  put(0, Math.min(4, cap - bits.length)); put(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  // Blocks with their error correction, interleaved.
  const raw = Math.floor(rawModules(v) / 8);
  const short = BLOCKS[v] - (raw % BLOCKS[v]);
  const len = Math.floor(raw / BLOCKS[v]);
  const div = divisor(PER[v]);
  const blocks = [];
  for (let i = 0, k = 0; i < BLOCKS[v]; i += 1) { const d = data.slice(k, k + len - PER[v] + (i < short ? 0 : 1)); k += d.length; const ecc = remainder(d, div); if (i < short) d.push(null); blocks.push(d.concat(ecc)); }
  const words = []; for (let i = 0; i < blocks[0].length; i += 1) for (const b of blocks) if (b[i] !== null) words.push(b[i]);

  const size = v * 4 + 17;
  const m = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array(size).fill(false));
  const set = (x, y, on) => { m[y][x] = !!on; fixed[y][x] = true; };
  for (let i = 0; i < size; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) { const d = Math.max(Math.abs(dx), Math.abs(dy)); const x = cx + dx; const y = cy + dy; if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4); }
  const at = alignment(v);
  at.forEach((x, i) => at.forEach((y, j) => { if ((i === 0 && j === 0) || (i === 0 && j === at.length - 1) || (i === at.length - 1 && j === 0)) return; for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (mask) => {
    const d = (1 << 3) | mask; let r = d; for (let i = 0; i < 10; i += 1) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412; const bit = (i) => (b >>> i) & 1;
    for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i += 1) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = (v << 12) | r; for (let i = 0; i < 18; i += 1) { const a = size - 11 + (i % 3); const c = Math.floor(i / 3); set(a, c, (b >>> i) & 1); set(c, a, (b >>> i) & 1); } }
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let t = 0; t < size; t += 1) for (let j = 0; j < 2; j += 1) { const x = right - j; const up = ((right + 1) & 2) === 0; const y = up ? size - 1 - t : t; if (!fixed[y][x] && k < words.length * 8) { m[y][x] = ((words[k >>> 3] >>> (7 - (k & 7))) & 1) === 1; k += 1; } } }
  // ponytail: always mask 0 instead of scoring all eight; scanners read any mask.
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!fixed[y][x] && MASK[0](x, y)) m[y][x] = !m[y][x];
  return m;
};
module.exports = qr;
