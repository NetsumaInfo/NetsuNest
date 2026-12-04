// Draws the NetsuNest icon (an egg in a nest) at 16, 48 and 128 px. No dependencies.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4); data.copy(out, 8);
  out.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data])), 8 + data.length);
  return out;
}

function draw(size) {
  const S = 4; // supersampling
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const colorAt = (x, y) => { // x,y in 0..1
    const egg = ((x - 0.5) / 0.2) ** 2 + ((y - 0.43) / 0.27) ** 2 <= 1;
    const bowl = y >= 0.5 && ((x - 0.5) / 0.44) ** 2 + ((y - 0.5) / 0.36) ** 2 <= 1;
    if (bowl) {
      const band = Math.floor((y - 0.5) * 18) % 2 === 0;
      return band ? [201, 130, 43] : [169, 102, 25];
    }
    if (egg) return [250, 240, 224];
    return null;
  };
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const c = colorAt((px + (sx + 0.5) / S) / size, (py + (sy + 0.5) / S) / size);
        if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
      }
      const o = py * (size * 4 + 1) + 1 + px * 4;
      raw[o] = a ? r / a : 0; raw[o + 1] = a ? g / a : 0; raw[o + 2] = a ? b / a : 0; raw[o + 3] = (a / (S * S)) * 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

for (const size of [16, 48, 128]) writeFileSync(new URL(`../extension/icons/${size}.png`, import.meta.url), draw(size));
console.log("icons written");
