'use strict';
// 產生測試用的 PNG 與 PDF（不需要任何外部套件）
// 用法：node test/helpers/make-fixtures.js

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const dir = path.join(__dirname, '..', 'fixtures');

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** 產生一張漸層 PNG。 */
function makePng(width, height) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const o = y * (width * 3 + 1) + 1 + x * 3;
      raw[o] = Math.round(30 + (x / width) * 60);
      raw[o + 1] = Math.round(100 + (y / height) * 80);
      raw[o + 2] = 220;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * 產生一張未壓縮的 RGB TIFF（漸層）。
 * IFD（含寬高）放在影像資料之後：很多掃描器與程式都這樣寫，只讀檔頭會讀不到尺寸。
 */
function makeTiff(width, height) {
  const dataLen = width * height * 3;
  const data = Buffer.alloc(dataLen);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3;
      data[o] = Math.round(220 - (x / width) * 120);
      data[o + 1] = Math.round(80 + (y / height) * 120);
      data[o + 2] = 60;
    }
  }
  const ifdOffset = 8 + dataLen + (dataLen % 2);
  const entries = [
    [256, 4, 1, width], // ImageWidth
    [257, 4, 1, height], // ImageLength
    [258, 3, 3, 'bps'], // BitsPerSample 8,8,8
    [259, 3, 1, 1], // Compression: 無
    [262, 3, 1, 2], // Photometric: RGB
    [273, 4, 1, 8], // StripOffsets
    [277, 3, 1, 3], // SamplesPerPixel
    [278, 4, 1, height], // RowsPerStrip
    [279, 4, 1, dataLen], // StripByteCounts
    [282, 5, 1, 'xres'], // XResolution
    [283, 5, 1, 'yres'], // YResolution
    [296, 3, 1, 2], // ResolutionUnit: inch
  ];
  const ifdLen = 2 + entries.length * 12 + 4;
  const extraOffset = ifdOffset + ifdLen;
  const extra = { bps: extraOffset, xres: extraOffset + 6, yres: extraOffset + 14 };
  const buf = Buffer.alloc(extraOffset + 22);
  buf.write('II', 0, 'ascii');
  buf.writeUInt16LE(42, 2);
  buf.writeUInt32LE(ifdOffset, 4);
  data.copy(buf, 8);
  buf.writeUInt16LE(entries.length, ifdOffset);
  entries.forEach(([tag, type, count, value], i) => {
    const o = ifdOffset + 2 + i * 12;
    buf.writeUInt16LE(tag, o);
    buf.writeUInt16LE(type, o + 2);
    buf.writeUInt32LE(count, o + 4);
    if (typeof value === 'string') buf.writeUInt32LE(extra[value], o + 8);
    else if (type === 3) buf.writeUInt16LE(value, o + 8);
    else buf.writeUInt32LE(value, o + 8);
  });
  buf.writeUInt32LE(0, ifdOffset + 2 + entries.length * 12); // 沒有下一個 IFD
  for (let k = 0; k < 3; k++) buf.writeUInt16LE(8, extra.bps + k * 2);
  buf.writeUInt32LE(72, extra.xres);
  buf.writeUInt32LE(1, extra.xres + 4);
  buf.writeUInt32LE(72, extra.yres);
  buf.writeUInt32LE(1, extra.yres + 4);
  return buf;
}

/** 產生一份多頁、每頁有文字的 PDF。 */
function makePdf(pages) {
  const objs = [];
  const add = (body) => objs.push(body) && objs.length;
  const catalog = add(null);
  const pagesObj = add(null);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const kids = [];
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 28 Tf 72 720 Td (DocReader PDF Test - Page ${i + 1}) Tj ET\nBT /F1 14 Tf 72 680 Td (This page is part of the DocReader test fixture.) Tj ET`;
    const content = add(`<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`);
    kids.push(
      add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`)
    );
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${pages} >>`;

  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

if (require.main === module) {
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'img', '示意圖.png'), makePng(480, 200));
  fs.writeFileSync(path.join(dir, 'html', 'logo.png'), makePng(120, 60));
  fs.writeFileSync(path.join(dir, 'sample.pdf'), makePdf(3));
  console.log('fixtures written to', dir);
}

module.exports = { makePng, makePdf, makeTiff };
