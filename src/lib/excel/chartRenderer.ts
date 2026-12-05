import { deflateSync } from "node:zlib";

// Crisp 5x7 uppercase/lowercase/numeric bitmap font
const FONT_5X7: Record<string, string[]> = {
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "00110", "00100", "01000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
};

type RGBA = [number, number, number, number];

class PixelSurface {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;

  constructor(width: number, height: number, bg: RGBA = [255, 255, 255, 255]) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
    this.fillRect(0, 0, width, height, bg);
  }

  fillRect(x: number, y: number, w: number, h: number, color: RGBA) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * this.width + px) * 4;
        this.data[idx] = color[0];
        this.data[idx + 1] = color[1];
        this.data[idx + 2] = color[2];
        this.data[idx + 3] = color[3];
      }
    }
  }

  drawBorderRect(x: number, y: number, w: number, h: number, color: RGBA, thickness = 1) {
    this.fillRect(x, y, w, thickness, color);
    this.fillRect(x, y + h - thickness, w, thickness, color);
    this.fillRect(x, y, thickness, h, color);
    this.fillRect(x + w - thickness, y, thickness, h, color);
  }

  drawText(x: number, y: number, text: string, color: RGBA, scale = 2) {
    const upper = text.toUpperCase();
    let cx = Math.floor(x);
    for (const ch of upper) {
      const glyph = FONT_5X7[ch] ?? FONT_5X7[" "];
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (glyph[row][col] === "1") {
            this.fillRect(cx + col * scale, y + row * scale, scale, scale, color);
          }
        }
      }
      cx += 6 * scale;
    }
  }

  toPngBuffer(): Buffer {
    const raw = Buffer.alloc(this.height * (1 + this.width * 4));
    for (let y = 0; y < this.height; y++) {
      const rowOffset = y * (1 + this.width * 4);
      raw[rowOffset] = 0; // filter None
      const srcOffset = y * this.width * 4;
      raw.set(this.data.subarray(srcOffset, srcOffset + this.width * 4), rowOffset + 1);
    }

    const compressed = deflateSync(raw, { level: 6 });

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.width, 0);
    ihdr.writeUInt32BE(this.height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      pngChunk("IHDR", ihdr),
      pngChunk("IDAT", compressed),
      pngChunk("IEND", Buffer.alloc(0)),
    ]);
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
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
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function formatRupeesAscii(paise: number): string {
  const rupees = Math.round(paise / 100);
  return `RS ${rupees.toLocaleString("en-IN")}`;
}

const C_NAVY: RGBA = [15, 36, 62, 255];
const C_TEAL: RGBA = [15, 118, 110, 255];
const C_EMERALD: RGBA = [5, 150, 105, 255];
const C_ROSE: RGBA = [225, 29, 72, 255];
const C_INDIGO: RGBA = [79, 70, 229, 255];
const C_AMBER: RGBA = [217, 119, 6, 255];
const C_SLATE_DARK: RGBA = [15, 23, 42, 255];
const C_SLATE_MUTED: RGBA = [100, 116, 139, 255];
const C_BORDER: RGBA = [203, 213, 225, 255];
const C_BAR_BG: RGBA = [241, 245, 249, 255];
const C_WHITE: RGBA = [255, 255, 255, 255];

export interface BuildingChartPoint {
  buildingName: string;
  totalBilledPaise: number;
  totalCollectedPaise: number;
  confirmedOutstandingPaise: number;
  unreconciledImportedPaise: number;
  collectionRatePct: number;
}

export function renderBuildingComparisonChartPng(
  buildings: BuildingChartPoint[]
): Buffer {
  const width = 920;
  const rowH = 74;
  const headerH = 92;
  const rowsCount = Math.max(1, buildings.length);
  const height = headerH + rowsCount * rowH + 34;

  const s = new PixelSurface(width, height, C_WHITE);
  s.drawBorderRect(0, 0, width, height, C_BORDER, 2);

  // Header
  s.fillRect(0, 0, width, 56, C_NAVY);
  s.drawText(22, 20, "BUILDING-WISE BILLED VS COLLECTED VS PENDING", C_WHITE, 2);

  // Legend
  s.fillRect(22, 70, 14, 14, C_NAVY);
  s.drawText(42, 70, "BILLED", C_SLATE_DARK, 2);
  s.fillRect(160, 70, 14, 14, C_EMERALD);
  s.drawText(180, 70, "COLLECTED", C_SLATE_DARK, 2);
  s.fillRect(340, 70, 14, 14, C_ROSE);
  s.drawText(360, 70, "PENDING", C_SLATE_DARK, 2);

  const maxVal = Math.max(
    1,
    ...buildings.flatMap((b) => [
      b.totalBilledPaise,
      b.totalCollectedPaise,
      b.confirmedOutstandingPaise + b.unreconciledImportedPaise,
    ])
  );

  const labelX = 22;
  const barX = 270;
  const barMaxW = 420;

  if (buildings.length === 0) {
    s.drawText(22, 120, "NO BUILDING DATA FOR CURRENT FILTERS", C_SLATE_MUTED, 2);
    return s.toPngBuffer();
  }

  buildings.forEach((b, i) => {
    const y = headerH + i * rowH;
    s.fillRect(16, y + rowH - 2, width - 32, 1, C_BAR_BG);

    const shortName = b.buildingName.slice(0, 18);
    s.drawText(labelX, y + 14, shortName, C_SLATE_DARK, 2);
    s.drawText(labelX, y + 38, `${b.collectionRatePct}% COLL`, C_TEAL, 2);

    const pendingPaise = b.confirmedOutstandingPaise + b.unreconciledImportedPaise;
    const bars: Array<{ val: number; color: RGBA; offset: number }> = [
      { val: b.totalBilledPaise, color: C_NAVY, offset: 8 },
      { val: b.totalCollectedPaise, color: C_EMERALD, offset: 28 },
      { val: pendingPaise, color: C_ROSE, offset: 48 },
    ];

    for (const bar of bars) {
      s.fillRect(barX, y + bar.offset, barMaxW, 14, C_BAR_BG);
      const w = bar.val > 0 ? Math.max(6, Math.round((bar.val / maxVal) * barMaxW)) : 0;
      if (w > 0) {
        s.fillRect(barX, y + bar.offset, w, 14, bar.color);
      }
      s.drawText(barX + barMaxW + 16, y + bar.offset, formatRupeesAscii(bar.val), bar.color, 2);
    }
  });

  return s.toPngBuffer();
}

export function renderModeAndMonthlyChartPng(
  paymentModes: {
    upiPaise: number;
    cashPaise: number;
    bankTransferPaise: number;
    chequePaise: number;
  },
  monthlyChart: Array<{ month: string; billedPaise: number; collectedPaise: number }>
): Buffer {
  const width = 920;
  const modeSectionH = 225;
  const monthlyRows = Math.max(1, monthlyChart.length);
  const height = modeSectionH + 72 + monthlyRows * 56 + 24;

  const s = new PixelSurface(width, height, C_WHITE);
  s.drawBorderRect(0, 0, width, height, C_BORDER, 2);

  s.fillRect(0, 0, width, 54, C_TEAL);
  s.drawText(22, 19, "PAYMENT MODE SHARE & MONTHLY TREND", C_WHITE, 2);

  const modes: Array<{ label: string; val: number; color: RGBA }> = [
    { label: "UPI", val: paymentModes.upiPaise, color: C_EMERALD },
    { label: "CASH", val: paymentModes.cashPaise, color: C_TEAL },
    { label: "BANK TRANSFER", val: paymentModes.bankTransferPaise, color: C_INDIGO },
    { label: "CHEQUE", val: paymentModes.chequePaise, color: C_AMBER },
  ];
  const modeTotal = Math.max(
    1,
    modes.reduce((sum, m) => sum + m.val, 0)
  );
  const modeSumRaw = modes.reduce((sum, m) => sum + m.val, 0);

  const barX = 240;
  const barMaxW = 430;
  modes.forEach((m, idx) => {
    const y = 74 + idx * 36;
    s.drawText(22, y + 3, m.label, C_SLATE_DARK, 2);
    s.fillRect(barX, y + 2, barMaxW, 18, C_BAR_BG);
    const w = m.val > 0 ? Math.max(6, Math.round((m.val / modeTotal) * barMaxW)) : 0;
    if (w > 0) s.fillRect(barX, y + 2, w, 18, m.color);
    const pct = modeSumRaw > 0 ? Math.round((m.val / modeTotal) * 100) : 0;
    s.drawText(barX + barMaxW + 14, y + 4, `${formatRupeesAscii(m.val)} (${pct}%)`, C_SLATE_DARK, 2);
  });

  // Monthly Section
  const mHeaderY = modeSectionH;
  s.fillRect(0, mHeaderY, width, 44, C_NAVY);
  s.drawText(22, mHeaderY + 14, "MONTHLY BILLED VS COLLECTED", C_WHITE, 2);

  const maxM = Math.max(
    1,
    ...monthlyChart.flatMap((m) => [m.billedPaise, m.collectedPaise])
  );

  if (monthlyChart.length === 0) {
    s.drawText(22, mHeaderY + 64, "NO MONTHLY BILLING DATA YET", C_SLATE_MUTED, 2);
    return s.toPngBuffer();
  }

  monthlyChart.forEach((m, idx) => {
    const y = mHeaderY + 56 + idx * 56;
    s.drawText(22, y + 14, m.month, C_SLATE_DARK, 2);

    s.fillRect(barX, y + 4, barMaxW, 14, C_BAR_BG);
    const wB = m.billedPaise > 0 ? Math.max(6, Math.round((m.billedPaise / maxM) * barMaxW)) : 0;
    if (wB > 0) s.fillRect(barX, y + 4, wB, 14, C_NAVY);
    s.drawText(barX + barMaxW + 14, y + 4, `B: ${formatRupeesAscii(m.billedPaise)}`, C_NAVY, 2);

    s.fillRect(barX, y + 24, barMaxW, 14, C_BAR_BG);
    const wC = m.collectedPaise > 0 ? Math.max(6, Math.round((m.collectedPaise / maxM) * barMaxW)) : 0;
    if (wC > 0) s.fillRect(barX, y + 24, wC, 14, C_EMERALD);
    s.drawText(barX + barMaxW + 14, y + 24, `C: ${formatRupeesAscii(m.collectedPaise)}`, C_EMERALD, 2);
  });

  return s.toPngBuffer();
}
