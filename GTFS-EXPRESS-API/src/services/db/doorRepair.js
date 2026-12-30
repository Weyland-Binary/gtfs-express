/**
 * The door's corrections, asked for by the person after the door refused a feed (`?door=repair`): each file the door
 * cannot read as its table is rewritten so that it reads, losing nothing. Written in UTF-16 or UTF-32, it is written
 * again in UTF-8; the empty lines before its header are left out; columns separated by semicolons or tabs are separated by commas, and a decimal comma of a number
 * column (stop_lat « 48,85 », a habit of the spreadsheets that write semicolons) becomes a point; a column name in
 * another case than the specification's is written in lower case; a name written twice keeps its first column, the
 * next ones renamed `<name>__2`, `<name>__3` with their values. What each file received is answered for the notice.
 */

"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const { TABLE_MAP } = require("./feedImport");
const { reasonOf } = require("./feedDoor");
const { createCsvReader, QUOTED } = require("../csvReader");

// The specification's number columns whose value a decimal comma would leave unreadable.
const DECIMAL_FIELDS = new Set(["stop_lat", "stop_lon", "shape_pt_lat", "shape_pt_lon", "shape_dist_traveled", "price", "amount", "length", "max_slope", "min_width"]);
const DECIMAL_COMMA = /^(\s*[+-]?\d+),(\d+\s*)$/;
// A header is read whole within it; a longer one is left to the refusal.
const HEADER_BYTES = 1 << 20;
const BOM = "﻿";

const replaceFile = async (file, write) => {
  const temp = `${file}.door-${process.pid}-${Date.now()}`;
  try {
    const out = fs.createWriteStream(temp);
    await write(out);
    await new Promise((resolve, reject) => {
      out.on("error", reject);
      out.end(resolve);
    });
    await fsp.rename(temp, file);
  } finally {
    await fsp.rm(temp, { force: true }).catch(() => {});
  }
};

const put = (out, text) => (out.write(text) ? null : new Promise((resolve) => out.once("drain", resolve)));

/** The byte order of a wide file: by its mark, else by where the zero bytes of its ASCII characters stand. */
const byteOrderOf = (head, width) => {
  if (width === 4) {
    if (head[0] === 0 && head[1] === 0 && head[2] === 0xfe && head[3] === 0xff) return "be";
    if (head[0] === 0xff && head[1] === 0xfe) return "le";
    return head[0] === 0 ? "be" : "le";
  }
  if (head[0] === 0xfe && head[1] === 0xff) return "be";
  if (head[0] === 0xff && head[1] === 0xfe) return "le";
  return head[0] === 0 ? "be" : "le";
};

/** A UTF-32 decoder fed by chunks, a code point split between two chunks kept for the next. */
const utf32Decoder = (order) => {
  let rest = Buffer.alloc(0);
  let first = true;
  return (chunk, last) => {
    const bytes = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    const whole = bytes.length - (bytes.length % 4);
    rest = bytes.subarray(whole);
    let text = "";
    for (let i = 0; i < whole; i += 4) {
      const cp = order === "be" ? bytes.readUInt32BE(i) : bytes.readUInt32LE(i);
      if (first && cp === 0xfeff) {
        first = false;
        continue;
      }
      first = false;
      text += cp <= 0x10ffff ? String.fromCodePoint(cp) : "�";
    }
    if (last && rest.length) text += "�";
    return text;
  };
};

/** The file written again in UTF-8, without its byte order mark. */
const toUtf8 = async (file, encoding) => {
  const fd = await fsp.open(file, "r");
  const head = Buffer.alloc(4);
  await fd.read(head, 0, 4, 0);
  await fd.close();
  const width = encoding === "UTF-32" ? 4 : 2;
  const order = byteOrderOf(head, width);
  const decode =
    width === 4
      ? utf32Decoder(order)
      : (() => {
          const decoder = new TextDecoder(order === "be" ? "utf-16be" : "utf-16le");
          return (chunk, last) => decoder.decode(chunk, { stream: !last });
        })();
  await replaceFile(file, async (out) => {
    for await (const chunk of fs.createReadStream(file)) await put(out, decode(chunk, false));
    await put(out, decode(Buffer.alloc(0), true));
  });
  return { encoding };
};

const lineEndOf = (text) => {
  const at = text.search(/\r\n|\r|\n/);
  if (at < 0) return "\n";
  return text[at] === "\r" ? (text[at + 1] === "\n" ? "\r\n" : "\r") : "\n";
};

const cellOut = (cell, quoted) => (quoted || /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell);

/** The file's columns separated by commas, its cells quoted where they were or where a comma now needs it. */
const toCommas = async (file, separator) => {
  let decimals = 0;
  await replaceFile(file, async (out) => {
    const reader = createCsvReader({ file: path.basename(file), separator, records: true });
    let eol = null;
    let numbers = null;
    let bom = false;
    const emit = async (rows) => {
      let text = "";
      for (const cells of rows) {
        const quoted = new Set(cells[QUOTED] || []);
        if (numbers === null) {
          numbers = new Set();
          cells.forEach((name, c) => {
            if (DECIMAL_FIELDS.has(name.replace(BOM, "").trim().replace(/^"|"$/g, "").toLowerCase())) numbers.add(c);
          });
        } else {
          for (const c of numbers) {
            if (typeof cells[c] === "string" && DECIMAL_COMMA.test(cells[c])) {
              cells[c] = cells[c].replace(DECIMAL_COMMA, "$1.$2");
              decimals += 1;
            }
          }
        }
        text += cells.map((cell, c) => cellOut(cell, quoted.has(c))).join(",") + eol;
      }
      if (text) await put(out, text);
    };
    let first = true;
    for await (const chunk of fs.createReadStream(file, { encoding: "utf8" })) {
      let text = chunk;
      if (first) {
        first = false;
        if (text.startsWith(BOM)) {
          bom = true;
          text = text.slice(1);
        }
        eol = lineEndOf(text);
        if (bom) await put(out, BOM);
      }
      await emit(reader.write(text));
    }
    if (eol === null) eol = "\n";
    await emit(reader.end());
  });
  return decimals > 0 ? { decimals } : {};
};

/** The file's header line rewritten by `rename(names) → names`, the rest of the file copied byte for byte. */
const rewriteHeader = async (file, rename) => {
  const fd = await fsp.open(file, "r");
  const buffer = Buffer.alloc(HEADER_BYTES);
  const { bytesRead } = await fd.read(buffer, 0, HEADER_BYTES, 0);
  await fd.close();
  const head = buffer.subarray(0, bytesRead);
  const lf = head.indexOf(0x0a);
  const cr = head.indexOf(0x0d);
  const end = [lf, cr].filter((i) => i >= 0).reduce((a, b) => Math.min(a, b), bytesRead);
  if (end === bytesRead && bytesRead === HEADER_BYTES) return false;
  const line = head.subarray(0, end).toString("utf8");
  const bom = line.startsWith(BOM);
  const cells = (bom ? line.slice(1) : line).split(",");
  const names = cells.map((cell) => cell.trim().replace(/^"(.*)"$/, "$1").trim());
  const renamed = rename(names);
  const header = (bom ? BOM : "") + cells.map((cell, i) => (renamed[i] === names[i] ? cell : cell.replace(names[i], renamed[i]))).join(",");
  await replaceFile(file, async (out) => {
    await put(out, header);
    for await (const chunk of fs.createReadStream(file, { start: end })) await put(out, chunk);
  });
  return true;
};

const toLowerNames = async (file, columns) => {
  const lower = new Set(columns);
  const done = await rewriteHeader(file, (names) => names.map((name) => (lower.has(name) ? name.toLowerCase() : name)));
  return done ? { columns } : null;
};

const toDistinctNames = async (file, columns) => {
  const twice = new Set(columns);
  const renamed = [];
  const done = await rewriteHeader(file, (names) => {
    const taken = new Set(names);
    const seen = new Set();
    return names.map((name) => {
      if (!twice.has(name)) return name;
      if (!seen.has(name)) {
        seen.add(name);
        return name;
      }
      let n = 2;
      while (taken.has(`${name}__${n}`)) n += 1;
      const next = `${name}__${n}`;
      taken.add(next);
      renamed.push([name, next]);
      return next;
    });
  });
  return done ? { renamed } : null;
};

/** The file without the empty lines before its header, its byte order mark kept. */
const withoutBlankHead = async (file) => {
  const fd = await fsp.open(file, "r");
  const buffer = Buffer.alloc(HEADER_BYTES);
  const { bytesRead } = await fd.read(buffer, 0, HEADER_BYTES, 0);
  await fd.close();
  const head = buffer.subarray(0, bytesRead);
  const bom = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf ? 3 : 0;
  let at = bom;
  let lines = 0;
  for (let i = bom; i < head.length; i++) {
    const byte = head[i];
    if (byte === 0x0a || byte === 0x0d) {
      if (byte === 0x0d && head[i + 1] === 0x0a) i += 1;
      at = i + 1;
      lines += 1;
    } else if (byte !== 0x20 && byte !== 0x09) break;
  }
  if (lines === 0) return null;
  await replaceFile(file, async (out) => {
    if (bom) await put(out, BOM);
    for await (const chunk of fs.createReadStream(file, { start: at })) await put(out, chunk);
  });
  return { lines };
};

const FIXES = {
  encoding: (file, reason) => toUtf8(file, reason.encoding),
  blank: (file) => withoutBlankHead(file),
  semicolon: (file) => toCommas(file, ";"),
  tab: (file) => toCommas(file, "\t"),
  case: (file, reason) => toLowerNames(file, reason.columns),
  duplicate: (file, reason) => toDistinctNames(file, reason.columns),
};

/**
 * Every file of `directory` the door cannot read as its table, rewritten until it reads: [{ file, causes: [cause],
 * encoding?, lines?, decimals?, columns?, renamed? }], in the tables' order. A file a cause comes back on after its fix is left
 * as it is, for the door to refuse.
 */
const repairAtDoor = async (directory) => {
  const repaired = [];
  for (const entry of TABLE_MAP) {
    const file = path.join(directory, `${entry.table}.txt`);
    if (!fs.existsSync(file)) continue;
    const done = { file: `${entry.table}.txt`, causes: [] };
    for (let reason = reasonOf(file, entry); reason; reason = reasonOf(file, entry)) {
      if (done.causes.includes(reason.cause)) break;
      const said = await FIXES[reason.cause](file, reason);
      if (!said) break;
      done.causes.push(reason.cause);
      Object.assign(done, said);
    }
    if (done.causes.length > 0) repaired.push(done);
  }
  return repaired;
};

/** Whether a door's refusal is one `repairAtDoor` settles. */
const REPAIRABLE = new Set(["UTF16_FILE", "BLANK_FIRST_LINE", "SEMICOLON_SEPARATED", "TAB_SEPARATED", "HEADER_CASE", "DUPLICATE_COLUMNS"]);

module.exports = { repairAtDoor, REPAIRABLE, _internals: { toUtf8, withoutBlankHead, toCommas, toLowerNames, toDistinctNames } };
