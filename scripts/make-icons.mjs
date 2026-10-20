import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";

const BACKGROUND = [0x06, 0x07, 0x08];
const DIAMOND = [0xb6, 0xf2, 0x5c];

/** Half-diagonal of the diamond as a share of the icon size; inside the maskable safe zone. */
const RADIUS = 0.3;
const SAMPLES = 4;

const out = resolve(import.meta.dirname, "../web/public/icons");

function covered(x, y, size) {
  const centre = size / 2;

  return Math.abs(x - centre) + Math.abs(y - centre) <= RADIUS * size;
}

function pixels(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1));

  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);

    for (let x = 0; x < size; x++) {
      let hits = 0;

      for (let sy = 0; sy < SAMPLES; sy++)
        for (let sx = 0; sx < SAMPLES; sx++)
          if (covered(x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES, size)) hits++;

      const share = hits / (SAMPLES * SAMPLES);

      for (let channel = 0; channel < 3; channel++)
        raw[row + 1 + x * 3 + channel] = Math.round(
          BACKGROUND[channel] + (DIAMOND[channel] - BACKGROUND[channel]) * share,
        );
    }
  }

  return raw;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;

  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;

  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;

  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);

  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, crc]);
}

function png(size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.writeUInt8(8, 8);
  header.writeUInt8(2, 9);

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels(size), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const hex = (rgb) => `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
const half = RADIUS * 512;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${hex(BACKGROUND)}"/>
  <path d="M256 ${256 - half} L${256 + half} 256 L256 ${256 + half} L${256 - half} 256 Z" fill="${hex(DIAMOND)}"/>
</svg>
`;

mkdirSync(out, { recursive: true });

writeFileSync(resolve(out, "icon.svg"), svg);

writeFileSync(resolve(out, "icon-192.png"), png(192));

writeFileSync(resolve(out, "icon-512.png"), png(512));

writeFileSync(resolve(out, "apple-touch-icon.png"), png(180));
