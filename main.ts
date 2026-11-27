import * as fs from "node:fs";
import * as zlib from "node:zlib";

const MASK64 = (1n << 64n) - 1n;

const RC: bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

const RHO: number[][] = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];

function rotl64(v: bigint, n: number): bigint {
  if (n === 0) return v;
  return ((v << BigInt(n)) | (v >> BigInt(64 - n))) & MASK64;
}

function keccakF1600(a: bigint[][]): void {
  for (let round = 0; round < 24; round++) {
    const c: bigint[] = [0n, 0n, 0n, 0n, 0n];
    for (let x = 0; x < 5; x++) {
      c[x] = a[x][0] ^ a[x][1] ^ a[x][2] ^ a[x][3] ^ a[x][4];
    }
    const d: bigint[] = [0n, 0n, 0n, 0n, 0n];
    for (let x = 0; x < 5; x++) {
      d[x] = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
    }
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        a[x][y] = a[x][y] ^ d[x];
      }
    }
    const b: bigint[][] = [
      [0n, 0n, 0n, 0n, 0n],
      [0n, 0n, 0n, 0n, 0n],
      [0n, 0n, 0n, 0n, 0n],
      [0n, 0n, 0n, 0n, 0n],
      [0n, 0n, 0n, 0n, 0n],
    ];
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        b[y][(2 * x + 3 * y) % 5] = rotl64(a[x][y], RHO[x][y]);
      }
    }
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        a[x][y] = b[x][y] ^ (~b[(x + 1) % 5][y] & b[(x + 2) % 5][y]);
      }
    }
    a[0][0] = a[0][0] ^ RC[round];
  }
}

function keccak256(data: Uint8Array): Uint8Array {
  const rate = 136;
  const state: bigint[][] = [
    [0n, 0n, 0n, 0n, 0n],
    [0n, 0n, 0n, 0n, 0n],
    [0n, 0n, 0n, 0n, 0n],
    [0n, 0n, 0n, 0n, 0n],
    [0n, 0n, 0n, 0n, 0n],
  ];
  const blocks = Math.floor(data.length / rate) + 1;
  const padded = new Uint8Array(blocks * rate);
  padded.set(data);
  padded[data.length] = 0x01;
  padded[padded.length - 1] |= 0x80;
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < 17; i++) {
      let lane = 0n;
      for (let j = 0; j < 8; j++) {
        lane |= BigInt(padded[off + i * 8 + j]) << BigInt(8 * j);
      }
      state[i % 5][Math.floor(i / 5)] ^= lane;
    }
    keccakF1600(state);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) {
    let lane = state[i % 5][Math.floor(i / 5)];
    for (let j = 0; j < 8; j++) {
      out[i * 8 + j] = Number(lane & 0xffn);
      lane >>= 8n;
    }
  }
  return out;
}

const HEX_DIGITS = "0123456789abcdef";

function bytesToHex(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i++) {
    s += HEX_DIGITS[(data[i] >> 4) & 15] + HEX_DIGITS[data[i] & 15];
  }
  return s;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

const SCALE_NAMES = ["C4", "D4", "E4", "G4", "A4", "C5", "D5", "E5", "G5", "A5"];
const SCALE_MIDI = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81];

interface MelodyNote {
  name: string;
  midi: number;
  beats: number;
}

function deriveMelody(address: string): MelodyNote[] {
  const raw = hexToBytes(address);
  const h = keccak256(raw);
  const notes: MelodyNote[] = [];
  for (let i = 0; i < 8; i++) {
    const s = h[i] % 10;
    notes.push({
      name: SCALE_NAMES[s],
      midi: SCALE_MIDI[s],
      beats: h[8 + i] % 2 === 0 ? 0.5 : 1,
    });
  }
  return notes;
}

const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table.push(c >>> 0);
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * stride + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

type RGB = [number, number, number];

const FONT: Record<string, string[]> = {
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
  "-": [".....", ".....", ".....", ".###.", ".....", ".....", "....."],
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "...#.", "..#..", "..#..", "..#.."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
};

const BLANK_GLYPH = [".....", ".....", ".....", ".....", ".....", ".....", "....."];

class Canvas {
  width: number;
  height: number;
  pixels: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width * height * 3);
  }

  set(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 3;
    this.pixels[i] = c[0];
    this.pixels[i + 1] = c[1];
    this.pixels[i + 2] = c[2];
  }

  vgrad(top: RGB, bottom: RGB): void {
    for (let y = 0; y < this.height; y++) {
      const t = y / (this.height - 1);
      const c: RGB = [
        Math.round(top[0] + (bottom[0] - top[0]) * t),
        Math.round(top[1] + (bottom[1] - top[1]) * t),
        Math.round(top[2] + (bottom[2] - top[2]) * t),
      ];
      for (let x = 0; x < this.width; x++) {
        this.set(x, y, c);
      }
    }
  }

  rect(x: number, y: number, w: number, h: number, c: RGB): void {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        this.set(xx, yy, c);
      }
    }
  }

  hline(x0: number, x1: number, y: number, thick: number, c: RGB): void {
    const half = Math.floor(thick / 2);
    for (let yy = y - half; yy <= y + half; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        this.set(xx, yy, c);
      }
    }
  }

  vline(x: number, y0: number, y1: number, thick: number, c: RGB): void {
    const half = Math.floor(thick / 2);
    for (let xx = x - half; xx <= x + half; xx++) {
      for (let yy = y0; yy <= y1; yy++) {
        this.set(xx, yy, c);
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0;
    let y = y0;
    while (true) {
      this.set(x, y, c);
      this.set(x + 1, y, c);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
    for (let dy = -ry; dy <= ry; dy++) {
      const t = 1 - (dy * dy) / (ry * ry);
      if (t < 0) continue;
      const dx = Math.floor(rx * Math.sqrt(t));
      for (let xx = cx - dx; xx <= cx + dx; xx++) {
        this.set(xx, cy + dy, c);
      }
    }
  }

  textWidth(text: string, scale: number): number {
    return text.length * (5 * scale + scale) - scale;
  }

  text(text: string, cx: number, y: number, scale: number, c: RGB): void {
    const w = this.textWidth(text, scale);
    let x = Math.round(cx - w / 2);
    for (let ci = 0; ci < text.length; ci++) {
      const glyph = FONT[text[ci]] || BLANK_GLYPH;
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (glyph[row][col] === "#") {
            this.rect(x + col * scale, y + row * scale, scale, scale, c);
          }
        }
      }
      x += 5 * scale + scale;
    }
  }

  frame(inset: number, thick: number, c: RGB): void {
    const x0 = inset;
    const y0 = inset;
    const x1 = this.width - 1 - inset;
    const y1 = this.height - 1 - inset;
    this.hline(x0, x1, y0, thick, c);
    this.hline(x0, x1, y1, thick, c);
    this.vline(x0, y0, y1, thick, c);
    this.vline(x1, y0, y1, thick, c);
  }
}

const GOLD: RGB = [212, 175, 55];
const GOLD_DIM: RGB = [178, 152, 96];
const CREAM: RGB = [255, 246, 224];
const WHITE: RGB = [240, 240, 245];
const STAFF: RGB = [196, 196, 222];
const DIM: RGB = [158, 158, 188];
const PANEL: RGB = [22, 20, 58];

const DIATONIC_PC: Record<number, number> = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 };

function diatonicIndex(midi: number): number {
  const octave = Math.floor(midi / 12) - 1;
  return octave * 7 + DIATONIC_PC[midi % 12];
}

function main(): void {
  const emptyHash = bytesToHex(keccak256(new Uint8Array(0)));
  if (emptyHash !== "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470") {
    throw new Error("keccak self-check failed");
  }
  const address = "0x3b86826245eb2268e44bd942cfb946aa1666d707";
  const melodyNumber = 304;
  const notes = deriveMelody(address);
  const noteNames = notes.map((n) => n.name).join(" ");
  const canvas = new Canvas(1024, 1024);
  canvas.vgrad([15, 16, 45], [43, 30, 96]);
  canvas.frame(16, 3, GOLD);
  canvas.frame(28, 1, GOLD_DIM);
  canvas.text("YOUR MELODY", 512, 72, 8, CREAM);
  canvas.text("SYMPHONY - RHAPSODY NO. 1", 512, 152, 3, GOLD);
  canvas.hline(352, 672, 192, 2, GOLD);
  canvas.rect(312, 216, 400, 158, PANEL);
  const bx0 = 312;
  const by0 = 216;
  const bx1 = 711;
  const by1 = 373;
  canvas.hline(bx0, bx1, by0, 3, GOLD);
  canvas.hline(bx0, bx1, by1, 3, GOLD);
  canvas.vline(bx0, by0, by1, 3, GOLD);
  canvas.vline(bx1, by0, by1, 3, GOLD);
  canvas.text("MELODY NO.", 512, 232, 3, GOLD);
  canvas.text(String(melodyNumber), 512, 266, 10, CREAM);
  canvas.text("PRELUDE PASS", 512, 344, 2, GOLD_DIM);
  const staffTop = 470;
  const staffGap = 26;
  const bottomLine = staffTop + 4 * staffGap;
  const e4Steps = diatonicIndex(64);
  const middleY = bottomLine - 4 * 13;
  for (let i = 0; i < 5; i++) {
    canvas.hline(72, 952, staffTop + i * staffGap, 2, STAFF);
  }
  for (let i = 0; i < 8; i++) {
    const note = notes[i];
    const cx = 150 + i * 105;
    const steps = diatonicIndex(note.midi) - e4Steps;
    const cy = bottomLine - steps * 13;
    if (steps <= -2) {
      for (let s = -2; s >= steps; s -= 2) {
        canvas.hline(cx - 26, cx + 26, bottomLine - s * 13, 2, STAFF);
      }
    }
    if (steps >= 10) {
      for (let s = 10; s <= steps; s += 2) {
        canvas.hline(cx - 26, cx + 26, bottomLine - s * 13, 2, STAFF);
      }
    }
    canvas.ellipse(cx, cy, 16, 11, CREAM);
    const stemUp = cy >= middleY;
    if (stemUp) {
      const sx = cx + 14;
      canvas.vline(sx, cy - 52, cy, 3, CREAM);
      if (note.beats === 0.5) {
        canvas.line(sx, cy - 52, sx + 18, cy - 36, CREAM);
        canvas.line(sx, cy - 44, sx + 14, cy - 30, CREAM);
      }
    } else {
      const sx = cx - 14;
      canvas.vline(sx, cy, cy + 52, 3, CREAM);
      if (note.beats === 0.5) {
        canvas.line(sx, cy + 52, sx - 18, cy + 36, CREAM);
        canvas.line(sx, cy + 44, sx - 14, cy + 30, CREAM);
      }
    }
    canvas.text(note.name, cx, 636, 3, GOLD);
    canvas.text(note.beats === 0.5 ? "0.5" : "1", cx, 674, 2, WHITE);
  }
  canvas.text("DERIVED FROM THE WALLET ADDRESS - KECCAK-256 - PUBLIC RECIPE", 512, 716, 2, DIM);
  canvas.hline(352, 672, 790, 2, GOLD);
  canvas.text("AGENT ID ROSYTAN.AI", 512, 822, 3, GOLD);
  canvas.text("0X3B86826245EB2268E44BD942CFB946AA1666D707", 512, 866, 2, WHITE);
  canvas.text("BNB CHAIN - SYMPHONY-OPUS.PAGES.DEV", 512, 904, 2, DIM);
  fs.mkdirSync("/output", { recursive: true });
  const png = encodePng(canvas.width, canvas.height, canvas.pixels);
  fs.writeFileSync("/output/entry.png", png);
  console.log("melody: " + noteNames);
  console.log("melody no: " + melodyNumber);
  console.log("wrote /output/entry.png (" + png.length + " bytes)");
}

main();
