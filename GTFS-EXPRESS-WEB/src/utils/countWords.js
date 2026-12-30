import { numberLocale } from "./formatDate";

/** The key's `.one` form for 1, its `.many` form otherwise, so each language writes its own agreement. */
export const countWords = (t, key, count, params = {}) => t(`${key}.${count === 1 ? "one" : "many"}`, { count, ...params });

// The interface's languages that write zero in the singular.
const ZERO_IS_ONE = new Set(["fr", "hi"]);

/** The same for a figure that may be zero, both forms writing {count}: « 0 erreur » in French, « 0 errors » in English. */
export const figureWords = (t, key, count, params = {}) => countWords(t, key, count === 0 && ZERO_IS_ONE.has(numberLocale().slice(0, 2)) ? 1 : count, { count, ...params });
