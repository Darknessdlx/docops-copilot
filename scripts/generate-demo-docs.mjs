import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const CANVAS_WIDTH = 1240;
const CANVAS_HEIGHT = 1650;

const COLORS = {
  white: [255, 255, 255],
  navy: [15, 23, 42],
  slateDark: [30, 41, 59],
  slateMuted: [71, 85, 105],
  surfaceLight: [248, 250, 252],
  surfaceTint: [241, 245, 249],
  totalBg: [238, 242, 255],
  borderDark: [100, 116, 139],
  borderMedium: [148, 163, 184],
  borderLight: [203, 213, 225],
  rowDivider: [226, 232, 240],
  accentBlue: [56, 189, 248],
  accentIndigo: [79, 70, 229],
  textMutedLight: [226, 232, 240],
};

// Cada glifo tiene altura fija de 12 filas:
// - Filas 0..1: acentos sobre mayusculas (fila 2 de separacion)
// - Filas 3..9: cuerpo principal de 7 filas (mayusculas, digitos, ascendentes y simbolos)
// - Filas 5..9: altura-x de minusculas
// - Filas 10..11: descendentes (g, j, p, q, y, coma, punto y coma, guion bajo)
const GLYPH_HEIGHT = 12;

const GLYPHS = {
  ' ': ['...', '...', '...', '...', '...', '...', '...', '...', '...', '...', '...', '...'],
  '!': ['..', '..', '..', '#.', '#.', '#.', '#.', '#.', '..', '#.', '..', '..'],
  '"': ['...', '...', '...', '#.#', '#.#', '#.#', '...', '...', '...', '...', '...', '...'],
  '#': ['.....', '.....', '.....', '.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.', '.....', '.....'],
  '$': ['.....', '.....', '..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..', '.....', '.....', '.....'],
  '%': ['.....', '.....', '.....', '##..#', '##.#.', '..#..', '..#..', '.#.##', '#..##', '.....', '.....', '.....'],
  '&': ['.....', '.....', '.....', '.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#', '.....', '.....'],
  "'": ['..', '..', '..', '#.', '#.', '..', '..', '..', '..', '..', '..', '..'],
  '(': ['...', '...', '...', '..#', '.#.', '#..', '#..', '#..', '.#.', '..#', '...', '...'],
  ')': ['...', '...', '...', '#..', '.#.', '..#', '..#', '..#', '.#.', '#..', '...', '...'],
  '*': ['.....', '.....', '.....', '.....', '#.#.#', '.###.', '#####', '.###.', '#.#.#', '.....', '.....', '.....'],
  '+': ['.....', '.....', '.....', '.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....', '.....', '.....'],
  ',': ['..', '..', '..', '..', '..', '..', '..', '..', '.#', '.#', '.#', '#.'],
  '-': ['....', '....', '....', '....', '....', '....', '####', '....', '....', '....', '....', '....'],
  '.': ['..', '..', '..', '..', '..', '..', '..', '..', '##', '##', '..', '..'],
  '/': ['.....', '.....', '.....', '....#', '...#.', '...#.', '..#..', '.#...', '.#...', '#....', '.....', '.....'],
  '0': ['....', '....', '....', '.##.', '#..#', '#..#', '#..#', '#..#', '#..#', '.##.', '....', '....'],
  '1': ['....', '....', '....', '..#.', '.##.', '..#.', '..#.', '..#.', '..#.', '.###', '....', '....'],
  '2': ['.....', '.....', '.....', '.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####', '.....', '.....'],
  '3': ['.....', '.....', '.....', '####.', '....#', '....#', '.###.', '....#', '....#', '####.', '.....', '.....'],
  '4': ['.....', '.....', '.....', '...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.', '.....', '.....'],
  '5': ['.....', '.....', '.....', '#####', '#....', '####.', '....#', '....#', '#...#', '.###.', '.....', '.....'],
  '6': ['.....', '.....', '.....', '.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.', '.....', '.....'],
  '7': ['.....', '.....', '.....', '#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...', '.....', '.....'],
  '8': ['.....', '.....', '.....', '.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.', '.....', '.....'],
  '9': ['.....', '.....', '.....', '.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.', '.....', '.....'],
  ':': ['..', '..', '..', '..', '..', '##', '##', '..', '##', '##', '..', '..'],
  ';': ['..', '..', '..', '..', '..', '##', '##', '..', '.#', '.#', '.#', '#.'],
  '<': ['....', '....', '....', '...#', '..#.', '.#..', '#...', '.#..', '..#.', '...#', '....', '....'],
  '=': ['....', '....', '....', '....', '....', '####', '....', '####', '....', '....', '....', '....'],
  '>': ['....', '....', '....', '#...', '.#..', '..#.', '...#', '..#.', '.#..', '#...', '....', '....'],
  '?': ['.....', '.....', '.....', '.###.', '#...#', '....#', '..##.', '..#..', '.....', '..#..', '.....', '.....'],
  '@': ['.....', '.....', '.....', '.###.', '#...#', '#.###', '#.#.#', '#.###', '#....', '.###.', '.....', '.....'],
  'A': ['.....', '.....', '.....', '.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#', '.....', '.....'],
  'B': ['.....', '.....', '.....', '####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.', '.....', '.....'],
  'C': ['.....', '.....', '.....', '.####', '#....', '#....', '#....', '#....', '#....', '.####', '.....', '.....'],
  'D': ['.....', '.....', '.....', '####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.', '.....', '.....'],
  'E': ['.....', '.....', '.....', '#####', '#....', '#....', '####.', '#....', '#....', '#####', '.....', '.....'],
  'F': ['.....', '.....', '.....', '#####', '#....', '#....', '####.', '#....', '#....', '#....', '.....', '.....'],
  'G': ['.....', '.....', '.....', '.####', '#....', '#....', '#.###', '#...#', '#...#', '.####', '.....', '.....'],
  'H': ['.....', '.....', '.....', '#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#', '.....', '.....'],
  'I': ['...', '...', '...', '###', '.#.', '.#.', '.#.', '.#.', '.#.', '###', '...', '...'],
  'J': ['.....', '.....', '.....', '..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..', '.....', '.....'],
  'K': ['.....', '.....', '.....', '#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#', '.....', '.....'],
  'L': ['....', '....', '....', '#...', '#...', '#...', '#...', '#...', '#...', '####', '....', '....'],
  'M': ['.....', '.....', '.....', '#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#', '.....', '.....'],
  'N': ['.....', '.....', '.....', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#', '.....', '.....'],
  'O': ['.....', '.....', '.....', '.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.', '.....', '.....'],
  'P': ['.....', '.....', '.....', '####.', '#...#', '#...#', '####.', '#....', '#....', '#....', '.....', '.....'],
  'Q': ['.....', '.....', '.....', '.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#', '.....', '.....'],
  'R': ['.....', '.....', '.....', '####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#', '.....', '.....'],
  'S': ['.....', '.....', '.....', '.####', '#....', '#....', '.###.', '....#', '....#', '####.', '.....', '.....'],
  'T': ['.....', '.....', '.....', '#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..', '.....', '.....'],
  'U': ['.....', '.....', '.....', '#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.', '.....', '.....'],
  'V': ['.....', '.....', '.....', '#...#', '#...#', '#...#', '#...#', '.#.#.', '.#.#.', '..#..', '.....', '.....'],
  'W': ['.....', '.....', '.....', '#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#', '.....', '.....'],
  'X': ['.....', '.....', '.....', '#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#', '.....', '.....'],
  'Y': ['.....', '.....', '.....', '#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..', '.....', '.....'],
  'Z': ['.....', '.....', '.....', '#####', '....#', '...#.', '..#..', '.#...', '#....', '#####', '.....', '.....'],
  '[': ['...', '...', '...', '###', '#..', '#..', '#..', '#..', '#..', '###', '...', '...'],
  '\\': ['.....', '.....', '.....', '#....', '.#...', '.#...', '..#..', '...#.', '...#.', '....#', '.....', '.....'],
  ']': ['...', '...', '...', '###', '..#', '..#', '..#', '..#', '..#', '###', '...', '...'],
  '^': ['.....', '.....', '.....', '..#..', '.#.#.', '#...#', '.....', '.....', '.....', '.....', '.....', '.....'],
  '_': ['.....', '.....', '.....', '.....', '.....', '.....', '.....', '.....', '.....', '.....', '#####', '.....'],
  '`': ['...', '...', '...', '#..', '.#.', '...', '...', '...', '...', '...', '...', '...'],
  'a': ['....', '....', '....', '....', '....', '.###', '...#', '.###', '#..#', '.###', '....', '....'],
  'b': ['....', '....', '....', '#...', '#...', '###.', '#..#', '#..#', '#..#', '###.', '....', '....'],
  'c': ['....', '....', '....', '....', '....', '.###', '#...', '#...', '#...', '.###', '....', '....'],
  'd': ['....', '....', '....', '...#', '...#', '.###', '#..#', '#..#', '#..#', '.###', '....', '....'],
  'e': ['....', '....', '....', '....', '....', '.###', '#..#', '####', '#...', '.###', '....', '....'],
  'f': ['...', '...', '...', '.##', '#..', '###', '#..', '#..', '#..', '#..', '...', '...'],
  'g': ['....', '....', '....', '....', '....', '.###', '#..#', '#..#', '.###', '...#', '...#', '###.'],
  'h': ['....', '....', '....', '#...', '#...', '###.', '#..#', '#..#', '#..#', '#..#', '....', '....'],
  'i': ['...', '...', '...', '.#.', '...', '##.', '.#.', '.#.', '.#.', '###', '...', '...'],
  'j': ['...', '...', '...', '..#', '...', '.##', '..#', '..#', '..#', '..#', '#.#', '.#.'],
  'k': ['....', '....', '....', '#...', '#...', '#..#', '#.#.', '##..', '#.#.', '#..#', '....', '....'],
  'l': ['..', '..', '..', '#.', '#.', '#.', '#.', '#.', '#.', '.#', '..', '..'],
  'm': ['.....', '.....', '.....', '.....', '.....', '##.#.', '#.#.#', '#.#.#', '#.#.#', '#...#', '.....', '.....'],
  'n': ['....', '....', '....', '....', '....', '###.', '#..#', '#..#', '#..#', '#..#', '....', '....'],
  'o': ['....', '....', '....', '....', '....', '.##.', '#..#', '#..#', '#..#', '.##.', '....', '....'],
  'p': ['....', '....', '....', '....', '....', '###.', '#..#', '#..#', '###.', '#...', '#...', '#...'],
  'q': ['....', '....', '....', '....', '....', '.###', '#..#', '#..#', '.###', '...#', '...#', '...#'],
  'r': ['....', '....', '....', '....', '....', '#.##', '##..', '#...', '#...', '#...', '....', '....'],
  's': ['....', '....', '....', '....', '....', '.###', '#...', '.##.', '...#', '###.', '....', '....'],
  't': ['...', '...', '...', '.#.', '.#.', '###', '.#.', '.#.', '.#.', '..#', '...', '...'],
  'u': ['....', '....', '....', '....', '....', '#..#', '#..#', '#..#', '#..#', '.###', '....', '....'],
  'v': ['.....', '.....', '.....', '.....', '.....', '#...#', '#...#', '#...#', '.#.#.', '..#..', '.....', '.....'],
  'w': ['.....', '.....', '.....', '.....', '.....', '#...#', '#...#', '#.#.#', '#.#.#', '.#.#.', '.....', '.....'],
  'x': ['....', '....', '....', '....', '....', '#..#', '.##.', '.##.', '.##.', '#..#', '....', '....'],
  'y': ['....', '....', '....', '....', '....', '#..#', '#..#', '#..#', '.###', '...#', '...#', '###.'],
  'z': ['....', '....', '....', '....', '....', '####', '..#.', '.#..', '#...', '####', '....', '....'],
  '{': ['...', '...', '...', '.##', '.#.', '.#.', '#..', '.#.', '.#.', '.##', '...', '...'],
  '|': ['..', '..', '..', '#.', '#.', '#.', '#.', '#.', '#.', '#.', '..', '..'],
  '}': ['...', '...', '...', '##.', '.#.', '.#.', '..#', '.#.', '.#.', '##.', '...', '...'],
  '~': ['.....', '.....', '.....', '.....', '.#..#', '#.##.', '.....', '.....', '.....', '.....', '.....', '.....'],
  'Á': ['...##', '..#..', '.....', '.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#', '.....', '.....'],
  'É': ['...##', '..#..', '.....', '#####', '#....', '#....', '####.', '#....', '#....', '#####', '.....', '.....'],
  'Í': ['..#', '.#.', '...', '###', '.#.', '.#.', '.#.', '.#.', '.#.', '###', '...', '...'],
  'Ó': ['...##', '..#..', '.....', '.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.', '.....', '.....'],
  'Ú': ['...##', '..#..', '.....', '#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.', '.....', '.....'],
  'Ñ': ['.##.#', '#..#.', '.....', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#', '.....', '.....'],
  'Ü': ['.....', '.#.#.', '.....', '#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.', '.....', '.....'],
  'á': ['....', '..##', '.#..', '....', '....', '.###', '...#', '.###', '#..#', '.###', '....', '....'],
  'é': ['....', '..##', '.#..', '....', '....', '.###', '#..#', '####', '#...', '.###', '....', '....'],
  'í': ['...', '.##', '#..', '...', '...', '##.', '.#.', '.#.', '.#.', '###', '...', '...'],
  'ó': ['....', '..##', '.#..', '....', '....', '.##.', '#..#', '#..#', '#..#', '.##.', '....', '....'],
  'ú': ['....', '..##', '.#..', '....', '....', '#..#', '#..#', '#..#', '#..#', '.###', '....', '....'],
  'ñ': ['....', '##.#', '.#.#', '....', '....', '###.', '#..#', '#..#', '#..#', '#..#', '....', '....'],
  'ü': ['....', '....', '#..#', '....', '....', '#..#', '#..#', '#..#', '#..#', '.###', '....', '....'],
  '¿': ['.....', '.....', '.....', '.....', '..#..', '.....', '..#..', '.##..', '#....', '#...#', '.###.', '.....'],
  '¡': ['..', '..', '..', '..', '#.', '..', '#.', '#.', '#.', '#.', '#.', '..'],
};

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lengthBuf = Buffer.alloc(4);
  lengthBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBuf, typeBuf, data, crcBuf]);
}

function encodePngRgb(width, height, rgbBuffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type RGB
  ihdrData[10] = 0; // compression method
  ihdrData[11] = 0; // filter method
  ihdrData[12] = 0; // interlace method

  const stride = width * 3;
  const rawScanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    rawScanlines[rowStart] = 0; // filter type None
    rgbBuffer.copy(rawScanlines, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressedIdat = zlib.deflateSync(rawScanlines, { level: 6 });

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdrData),
    makePngChunk('IDAT', compressedIdat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

class Canvas {
  constructor(width, height, bgColor = COLORS.white) {
    this.width = width;
    this.height = height;
    this.data = Buffer.alloc(width * height * 3);
    this.fillRect(0, 0, width, height, bgColor);
  }

  fillRect(x, y, width, height, color) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + width));
    const y1 = Math.min(this.height, Math.floor(y + height));
    const [r, g, b] = color;

    for (let py = y0; py < y1; py += 1) {
      let offset = (py * this.width + x0) * 3;
      for (let px = x0; px < x1; px += 1) {
        this.data[offset] = r;
        this.data[offset + 1] = g;
        this.data[offset + 2] = b;
        offset += 3;
      }
    }
  }

  strokeRect(x, y, width, height, thickness, color) {
    this.fillRect(x, y, width, thickness, color);
    this.fillRect(x, y + height - thickness, width, thickness, color);
    this.fillRect(x, y, thickness, height, color);
    this.fillRect(x + width - thickness, y, thickness, height, color);
  }

  resolveGlyph(ch) {
    if (Object.prototype.hasOwnProperty.call(GLYPHS, ch)) {
      return GLYPHS[ch];
    }
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (Object.prototype.hasOwnProperty.call(GLYPHS, base)) {
      return GLYPHS[base];
    }
    return GLYPHS['?'];
  }

  measureTextWidth(text, scale = 3, trackingCols = 1) {
    if (!text) {
      return 0;
    }
    const chars = Array.from(text);
    let totalCols = 0;
    for (let i = 0; i < chars.length; i += 1) {
      const glyph = this.resolveGlyph(chars[i]);
      totalCols += glyph[0].length;
      if (i < chars.length - 1) {
        totalCols += trackingCols;
      }
    }
    return totalCols * scale;
  }

  drawText(text, x, y, options = {}) {
    const {
      scale = 3,
      color = COLORS.navy,
      align = 'left',
      trackingCols = 1,
    } = options;

    const chars = Array.from(text);
    const totalWidth = this.measureTextWidth(text, scale, trackingCols);
    let cursorX = Math.floor(x);
    if (align === 'right') {
      cursorX = Math.floor(x - totalWidth);
    } else if (align === 'center') {
      cursorX = Math.floor(x - totalWidth / 2);
    }

    const baseY = Math.floor(y);
    for (let i = 0; i < chars.length; i += 1) {
      const glyph = this.resolveGlyph(chars[i]);
      const cols = glyph[0].length;
      for (let row = 0; row < GLYPH_HEIGHT; row += 1) {
        const line = glyph[row];
        for (let col = 0; col < cols; col += 1) {
          if (line[col] === '#') {
            this.fillRect(
              cursorX + col * scale,
              baseY + row * scale,
              scale,
              scale,
              color,
            );
          }
        }
      }
      cursorX += (cols + trackingCols) * scale;
    }

    return totalWidth;
  }

  wrapText(text, maxWidthPx, scale = 3, trackingCols = 1) {
    const words = text.trim().split(/\s+/);
    const lines = [];
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (this.measureTextWidth(candidate, scale, trackingCols) <= maxWidthPx) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
        }
        currentLine = word;
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
    return lines;
  }

  drawWrappedText(text, x, y, maxWidthPx, options = {}) {
    const {
      scale = 3,
      color = COLORS.slateDark,
      lineHeight = 46,
      trackingCols = 1,
    } = options;

    const lines = this.wrapText(text, maxWidthPx, scale, trackingCols);
    let currentY = y;
    for (const line of lines) {
      this.drawText(line, x, currentY, { scale, color, trackingCols });
      currentY += lineHeight;
    }
    return currentY;
  }

  toPngBuffer() {
    return encodePngRgb(this.width, this.height, this.data);
  }
}

function drawKeyValueRow(canvas, label, value, xLabel, xValue, y, options = {}) {
  const {
    scale = 3,
    labelColor = COLORS.slateMuted,
    valueColor = COLORS.navy,
  } = options;
  canvas.drawText(label, xLabel, y, { scale, color: labelColor });
  canvas.drawText(value, xValue, y, { scale, color: valueColor });
}

function renderContractPng() {
  const canvas = new Canvas(CANVAS_WIDTH, CANVAS_HEIGHT, COLORS.white);
  const margin = 64;
  const contentWidth = CANVAS_WIDTH - margin * 2;

  // Cabecera contrastada superior
  canvas.fillRect(margin, 52, contentWidth, 148, COLORS.navy);
  canvas.fillRect(margin, 194, contentWidth, 6, COLORS.accentBlue);
  canvas.drawText('CONTRATO DE SERVICIOS CLOUD', margin + 36, 76, {
    scale: 4,
    color: COLORS.white,
  });
  canvas.drawText('ACUERDO MARCO DE INFRAESTRUCTURA Y OPERACION DEDICADA', margin + 36, 140, {
    scale: 3,
    color: COLORS.textMutedLight,
  });

  // Seccion 1: Datos generales y tope mensual
  canvas.drawText('1. IDENTIFICACION Y TERMINOS ECONOMICOS', margin, 240, {
    scale: 3,
    color: COLORS.navy,
  });
  canvas.fillRect(margin, 282, contentWidth, 3, COLORS.borderDark);

  const metaBoxY = 304;
  const metaBoxHeight = 368;
  canvas.fillRect(margin, metaBoxY, contentWidth, metaBoxHeight, COLORS.surfaceLight);
  canvas.strokeRect(margin, metaBoxY, contentWidth, metaBoxHeight, 2, COLORS.borderLight);

  const metaRows = [
    ['Proveedor:', 'CloudHosting LATAM S.A.'],
    ['Contrato No.:', 'CTR-CH-2026-001'],
    ['Fecha de Inicio:', '2026-01-15'],
    ['Fecha de Renovacion:', '2027-01-15'],
    ['Divisa:', 'USD'],
    ['Tope Mensual Pactado:', '$1,200.00 USD'],
    ['Monthly Cap:', '$1,200.00 USD'],
  ];

  let cursorY = metaBoxY + 24;
  for (let i = 0; i < metaRows.length; i += 1) {
    const [label, value] = metaRows[i];
    const isCapRow = i >= 5;
    drawKeyValueRow(
      canvas,
      label,
      value,
      margin + 28,
      margin + 430,
      cursorY,
      {
        scale: 3,
        labelColor: isCapRow ? COLORS.navy : COLORS.slateMuted,
        valueColor: COLORS.navy,
      },
    );
    if (i < metaRows.length - 1) {
      canvas.fillRect(margin + 24, cursorY + 40, contentWidth - 48, 1, COLORS.rowDivider);
    }
    cursorY += 48;
  }

  // Seccion 2: Clausulas clave
  const clausesSectionY = 700;
  canvas.drawText('2. CLAUSULAS CONTRACTUALES PRINCIPALES', margin, clausesSectionY, {
    scale: 3,
    color: COLORS.navy,
  });
  canvas.fillRect(margin, clausesSectionY + 42, contentWidth, 3, COLORS.borderDark);

  const clauses = [
    {
      heading: 'Cláusula 1 - Tope Mensual Fijo:',
      body: 'El proveedor CloudHosting LATAM S.A. establece un Tope Mensual Fijo de $1,200.00 USD por el servicio de infraestructura cloud contratado. Cualquier cargo excedente sin orden de compra firmada será rechazado en auditoría.',
    },
    {
      heading: 'Cláusula 2 - Renovación Automática:',
      body: 'Este contrato contempla renovación automática por un período adicional de doce meses si el cliente no notifica por escrito su voluntad de no renovar al menos 60 días antes del 2027-01-15.',
    },
    {
      heading: 'Cláusula 3 - Penalización por Terminación Anticipada:',
      body: 'En caso de cancelación anticipada por parte del cliente previo al vencimiento pactado, aplicará una penalización del 25% por terminación anticipada calculada sobre el saldo restante del período anual vigente.',
    },
  ];

  let clauseY = clausesSectionY + 64;
  for (const clause of clauses) {
    canvas.fillRect(margin, clauseY + 6, 8, 30, COLORS.accentIndigo);
    canvas.drawText(clause.heading, margin + 22, clauseY, {
      scale: 3,
      color: COLORS.navy,
    });
    clauseY += 44;
    clauseY = canvas.drawWrappedText(clause.body, margin + 22, clauseY, contentWidth - 28, {
      scale: 3,
      color: COLORS.slateDark,
      lineHeight: 43,
    });
    clauseY += 20;
  }

  // Bloque de firmas y pie oficial
  const sigBoxY = 1384;
  canvas.fillRect(margin, sigBoxY, contentWidth, 2, COLORS.borderMedium);

  canvas.fillRect(margin + 24, sigBoxY + 66, 460, 2, COLORS.navy);
  canvas.drawText('CloudHosting LATAM S.A.', margin + 24, sigBoxY + 80, {
    scale: 3,
    color: COLORS.navy,
  });
  canvas.drawText('Representante Legal del Proveedor', margin + 24, sigBoxY + 118, {
    scale: 3,
    color: COLORS.slateMuted,
  });

  canvas.fillRect(margin + 628, sigBoxY + 66, 460, 2, COLORS.navy);
  canvas.drawText('Administración Financiera PyME', margin + 628, sigBoxY + 80, {
    scale: 3,
    color: COLORS.navy,
  });
  canvas.drawText('Dirección de Finanzas y Compras', margin + 628, sigBoxY + 118, {
    scale: 3,
    color: COLORS.slateMuted,
  });

  canvas.fillRect(margin, 1554, contentWidth, 2, COLORS.borderLight);
  canvas.drawText(
    'DocOps Copilot - Contrato CTR-CH-2026-001 | Pagina 1 de 1',
    margin,
    1578,
    { scale: 3, color: COLORS.slateMuted },
  );

  return canvas.toPngBuffer();
}

function renderInvoicePng() {
  const canvas = new Canvas(CANVAS_WIDTH, CANVAS_HEIGHT, COLORS.white);
  const margin = 60;
  const contentWidth = CANVAS_WIDTH - margin * 2;

  // Cabecera contrastada superior
  canvas.fillRect(margin, 52, contentWidth, 148, COLORS.navy);
  canvas.fillRect(margin, 194, contentWidth, 6, COLORS.accentBlue);
  canvas.drawText('FACTURA COMERCIAL / INVOICE', margin + 36, 76, {
    scale: 4,
    color: COLORS.white,
  });
  canvas.drawText('CloudHosting LATAM S.A. - Servicios de Infraestructura Cloud', margin + 36, 140, {
    scale: 3,
    color: COLORS.textMutedLight,
  });

  // Paneles de emisor / factura optimizados para Textract AnalyzeExpense
  const cardY = 232;
  const cardHeight = 252;
  const leftCardW = 592;
  const gapW = 24;
  const rightCardX = margin + leftCardW + gapW;
  const rightCardW = contentWidth - leftCardW - gapW;

  canvas.fillRect(margin, cardY, leftCardW, cardHeight, COLORS.surfaceLight);
  canvas.strokeRect(margin, cardY, leftCardW, cardHeight, 2, COLORS.borderLight);
  canvas.drawText('Vendor: CloudHosting LATAM S.A.', margin + 22, cardY + 22, {
    scale: 3,
    color: COLORS.navy,
  });
  canvas.drawText('Tax ID: CHL-210418-LAT', margin + 22, cardY + 72, {
    scale: 3,
    color: COLORS.slateDark,
  });
  canvas.drawText('Contract Ref: CTR-CH-2026-001', margin + 22, cardY + 122, {
    scale: 3,
    color: COLORS.slateDark,
  });
  canvas.drawText('Bill To: Administracion PyME Demo', margin + 22, cardY + 172, {
    scale: 3,
    color: COLORS.slateMuted,
  });

  canvas.fillRect(rightCardX, cardY, rightCardW, cardHeight, COLORS.surfaceLight);
  canvas.strokeRect(rightCardX, cardY, rightCardW, cardHeight, 2, COLORS.borderLight);
  canvas.drawText('Invoice Number: CH-2026-0891', rightCardX + 22, cardY + 22, {
    scale: 3,
    color: COLORS.navy,
  });
  canvas.drawText('Invoice Date: 2026-11-01', rightCardX + 22, cardY + 72, {
    scale: 3,
    color: COLORS.slateDark,
  });
  canvas.drawText('Due Date: 2026-11-30', rightCardX + 22, cardY + 122, {
    scale: 3,
    color: COLORS.slateDark,
  });
  canvas.drawText('Currency: USD', rightCardX + 22, cardY + 172, {
    scale: 3,
    color: COLORS.navy,
  });

  // Seccion de partidas
  const tableTitleY = 532;
  canvas.drawText('DETALLE DE PARTIDAS FACTURADAS', margin, tableTitleY, {
    scale: 3,
    color: COLORS.navy,
  });

  const tableY = 582;
  const colDescX = margin + 20;
  const colQtyRightX = margin + 694;
  const colUnitRightX = margin + 900;
  const colTotalRightX = margin + contentWidth - 20;

  // Encabezado de tabla
  const headerH = 68;
  canvas.fillRect(margin, tableY, contentWidth, headerH, COLORS.surfaceTint);
  canvas.strokeRect(margin, tableY, contentWidth, headerH, 2, COLORS.borderLight);
  canvas.fillRect(margin, tableY + headerH - 3, contentWidth, 3, COLORS.borderDark);

  const headerTextY = tableY + 16;
  canvas.drawText('Descripcion', colDescX, headerTextY, { scale: 3, color: COLORS.navy });
  canvas.drawText('Cant', colQtyRightX, headerTextY, {
    scale: 3,
    color: COLORS.navy,
    align: 'right',
  });
  canvas.drawText('Precio Unit', colUnitRightX, headerTextY, {
    scale: 3,
    color: COLORS.navy,
    align: 'right',
  });
  canvas.drawText('Importe', colTotalRightX, headerTextY, {
    scale: 3,
    color: COLORS.navy,
    align: 'right',
  });

  const lineItems = [
    {
      description: 'Clúster Cloud Dedicado (Plan Base Mensual)',
      quantity: '1',
      unitPrice: '$1,200.00',
      amount: '$1,200.00',
    },
    {
      description: 'Nodos de Cómputo Adicionales (Sin OC)',
      quantity: '1',
      unitPrice: '$136.21',
      amount: '$136.21',
    },
  ];

  const rowH = 82;
  let rowY = tableY + headerH;
  for (let i = 0; i < lineItems.length; i += 1) {
    const item = lineItems[i];
    canvas.fillRect(margin, rowY, contentWidth, rowH, COLORS.white);
    canvas.fillRect(margin, rowY, 2, rowH, COLORS.borderLight);
    canvas.fillRect(margin + contentWidth - 2, rowY, 2, rowH, COLORS.borderLight);

    const textY = rowY + 23;
    canvas.drawText(item.description, colDescX, textY, { scale: 3, color: COLORS.slateDark });
    canvas.drawText(item.quantity, colQtyRightX, textY, {
      scale: 3,
      color: COLORS.slateDark,
      align: 'right',
    });
    canvas.drawText(item.unitPrice, colUnitRightX, textY, {
      scale: 3,
      color: COLORS.slateDark,
      align: 'right',
    });
    canvas.drawText(item.amount, colTotalRightX, textY, {
      scale: 3,
      color: COLORS.navy,
      align: 'right',
    });

    const bottomColor = i === lineItems.length - 1 ? COLORS.borderMedium : COLORS.rowDivider;
    canvas.fillRect(margin, rowY + rowH - 2, contentWidth, 2, bottomColor);
    rowY += rowH;
  }

  // Bloque de totales alineado a la derecha
  const totalsX = margin + 520;
  const totalsW = contentWidth - 520;
  const totalsY = 864;
  const totalsH = 260;

  canvas.fillRect(totalsX, totalsY, totalsW, totalsH, COLORS.surfaceLight);
  canvas.strokeRect(totalsX, totalsY, totalsW, totalsH, 2, COLORS.borderMedium);

  const tLabelX = totalsX + 26;
  const tValueX = totalsX + totalsW - 26;

  canvas.drawText('Subtotal:', tLabelX, totalsY + 28, { scale: 3, color: COLORS.slateMuted });
  canvas.drawText('$1,336.21', tValueX, totalsY + 28, {
    scale: 3,
    color: COLORS.navy,
    align: 'right',
  });
  canvas.fillRect(totalsX + 20, totalsY + 78, totalsW - 40, 1, COLORS.rowDivider);

  canvas.drawText('Tax (16% IVA):', tLabelX, totalsY + 96, {
    scale: 3,
    color: COLORS.slateMuted,
  });
  canvas.drawText('$213.79', tValueX, totalsY + 96, {
    scale: 3,
    color: COLORS.navy,
    align: 'right',
  });

  canvas.fillRect(totalsX, totalsY + 150, totalsW, 3, COLORS.navy);
  canvas.fillRect(totalsX + 2, totalsY + 153, totalsW - 4, totalsH - 155, COLORS.totalBg);

  canvas.drawText('TOTAL DUE:', tLabelX, totalsY + 186, { scale: 3, color: COLORS.navy });
  canvas.drawText('$1,550.00 USD', tValueX, totalsY + 180, {
    scale: 4,
    color: COLORS.navy,
    align: 'right',
  });

  // Notas fiscales y referencia de auditoria
  const notesY = 1196;
  canvas.drawText('OBSERVACIONES Y CONDICIONES DE PAGO', margin, notesY, {
    scale: 3,
    color: COLORS.navy,
  });
  canvas.fillRect(margin, notesY + 42, contentWidth, 2, COLORS.borderMedium);

  const notes = [
    '- Forma de pago: Transferencia electronica bancaria (plazo 30 dias).',
    '- Referencia contractual: CTR-CH-2026-001 (CloudHosting LATAM S.A.).',
    '- Cargo adicional facturado sin orden de compra previa: $136.21 USD + IVA.',
    '- Importe total requerido para liquidacion inmediata: $1,550.00 USD.',
  ];

  let noteCursorY = notesY + 68;
  for (const note of notes) {
    noteCursorY = canvas.drawWrappedText(note, margin, noteCursorY, contentWidth, {
      scale: 3,
      color: COLORS.slateDark,
      lineHeight: 46,
    });
    noteCursorY += 10;
  }

  canvas.fillRect(margin, 1546, contentWidth, 2, COLORS.borderLight);
  canvas.drawText(
    'CloudHosting LATAM S.A. | Factura CH-2026-0891 | Pagina 1 de 1',
    margin,
    1570,
    { scale: 3, color: COLORS.slateMuted },
  );

  return canvas.toPngBuffer();
}

function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, '..');
  const outDir = path.join(repoRoot, 'public', 'demo-docs');

  fs.mkdirSync(outDir, { recursive: true });

  const contractPath = path.join(outDir, 'contrato-cloudhosting-latam.png');
  const invoicePath = path.join(outDir, 'factura-cloudhosting-sobrecobro.png');
  const duplicatePath = path.join(outDir, 'factura-cloudhosting-duplicada.png');

  const contractPng = renderContractPng();
  fs.writeFileSync(contractPath, contractPng);

  const invoicePng = renderInvoicePng();
  fs.writeFileSync(invoicePath, invoicePng);

  fs.copyFileSync(invoicePath, duplicatePath);

  const contractBytes = fs.readFileSync(contractPath);
  const invoiceBytes = fs.readFileSync(invoicePath);
  const duplicateBytes = fs.readFileSync(duplicatePath);

  const contractHash = sha256Hex(contractBytes);
  const invoiceHash = sha256Hex(invoiceBytes);
  const duplicateHash = sha256Hex(duplicateBytes);

  if (invoiceHash !== duplicateHash) {
    throw new Error(
      `Fallo verificacion SHA-256: factura (${invoiceHash}) != duplicada (${duplicateHash})`,
    );
  }

  console.log(`Directorio de salida: ${outDir}`);
  console.log(
    `[OK] contrato-cloudhosting-latam.png | ${CANVAS_WIDTH}x${CANVAS_HEIGHT} | ${contractBytes.length} bytes | sha256=${contractHash}`,
  );
  console.log(
    `[OK] factura-cloudhosting-sobrecobro.png | ${CANVAS_WIDTH}x${CANVAS_HEIGHT} | ${invoiceBytes.length} bytes | sha256=${invoiceHash}`,
  );
  console.log(
    `[OK] factura-cloudhosting-duplicada.png | ${CANVAS_WIDTH}x${CANVAS_HEIGHT} | ${duplicateBytes.length} bytes | sha256=${duplicateHash} (identico byte a byte)`,
  );
}

main();
