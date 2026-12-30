/**
 * The published lists a search reads, kept at hand: in memory, and as a copy in the uploads folder that a restart
 * finds. A list past its age still answers and is brought up to date behind; only one nobody has asked for here yet,
 * or whose source has not answered for a week, is waited for.
 */

"use strict";

const fsp = require("fs/promises");
const path = require("path");
const zlib = require("zlib");
const { promisify } = require("util");
const { track } = require("../../utils/pendingWork");

const [gzip, gunzip] = [promisify(zlib.gzip), promisify(zlib.gunzip)];
const LOOK_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000; // a source that failed is left alone meanwhile
const STANDS_MS = 7 * 24 * 60 * 60 * 1000;

const lists = [];
let folder = null; // where the copies are; memory alone until start() names it

/**
 * `download(fetchImpl)` gives the source's text and `read(text)` the list, an array or a map: the text is what the
 * copy holds, so another version of `read` reads it as it would the source.
 */
const keptList = ({ name, ttl, download, read }) => {
  let held = null; // { at, value }
  let failed = null; // { at, error }
  let asked = null; // the download in flight
  let restored = null; // the copy's reading

  const copy = () => path.join(folder, `_catalog-${name}.gz`);

  // None of these lists is ever empty: a source answering nothing has failed, and must not replace what is held.
  const listOf = (text) => {
    const value = read(text);
    if (!(value.size ?? value.length)) throw new Error("an empty list");
    return value;
  };

  const readCopy = async () => {
    try {
      const { mtimeMs } = await fsp.stat(copy());
      const value = listOf((await gunzip(await fsp.readFile(copy()))).toString("utf8"));
      held ??= { at: Math.min(mtimeMs, Date.now()), value };
    } catch (err) {
      if (err.code !== "ENOENT") console.warn(`[catalog] the copy of ${name} cannot be read: ${err.message}`);
    }
  };
  const restore = () => (folder ? (restored ??= readCopy()) : null);

  const writeCopy = async (text) => {
    const part = `${copy()}.part`;
    try {
      await fsp.mkdir(folder, { recursive: true });
      await fsp.writeFile(part, await gzip(text));
      await fsp.rename(part, copy());
    } catch (err) {
      console.warn(`[catalog] ${name} could not be kept: ${err.message}`);
      await fsp.rm(part, { force: true }).catch(() => {});
    }
  };

  const bringUpToDate = async (fetchImpl) => {
    try {
      const text = await download(fetchImpl);
      held = { at: Date.now(), value: listOf(text) };
      failed = null;
      if (folder) track(writeCopy(text));
      return held.value;
    } catch (error) {
      failed = { at: Date.now(), error };
      console.warn(`[catalog] ${name} could not be read from its source: ${error.message}`);
      throw error;
    }
  };
  const ask = (fetchImpl) => (asked ??= bringUpToDate(fetchImpl).finally(() => (asked = null)));

  const get = async (fetchImpl) => {
    await restore();
    const age = held ? Date.now() - held.at : Infinity;
    const stands = age < STANDS_MS;
    if (age >= ttl && !(failed && Date.now() - failed.at < RETRY_MS)) {
      const fresh = ask(fetchImpl);
      if (!stands) return fresh;
      track(fresh);
    }
    if (!stands) throw failed.error;
    return held.value;
  };

  const list = {
    get,
    /** The list held, whatever its age, or null: never a call of its own. */
    peek: () => held?.value ?? null,
    keepUp: async () => {
      await restore();
      if (held) await get(fetch).catch(() => {});
    },
    reset: () => {
      held = failed = asked = restored = null;
    },
  };
  lists.push(list);
  return list;
};

const keepUp = () => Promise.all(lists.map((list) => list.keepUp()));

/** From the server's start: the copies are read from `dir`, and the lists already asked for here stay up to date. */
const start = (dir) => {
  folder = dir;
  if (process.env.NODE_ENV !== "test") setInterval(keepUp, LOOK_MS).unref();
  return keepUp();
};

module.exports = { keptList, start, _internals: { keepUp, RETRY_MS, STANDS_MS, stop: () => (folder = null) } };
