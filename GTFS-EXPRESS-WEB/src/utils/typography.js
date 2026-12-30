/** How a language sets its texts: what is read together stays on one line, and what goes between two things said one after the other. */
// Its extension is written: the build's own scripts read this module without a bundler.
import { localeOf } from "./formatDate.js";

const GLUE = "\u00a0";
const UNIT = /(\d|\}) (?=(?:km\/h|km|m|min|Min\.|h|Uhr|s|ms|%|€|[KMG]B|[KMG]o|मी|किमी|मिनट)(?![\p{L}\p{M}\d])|米|公里|分钟|点)/gu;

/** A text as it is shown: a figure never parted from its unit, a quoted word from its guillemets, « am » from its hour nor, in French, a sign from the word it follows. */
export const heldTogether = (text, language) => {
  const held = text.replace(UNIT, `$1${GLUE}`).replaceAll("« ", `«${GLUE}`).replaceAll(" »", `${GLUE}»`);
  if (language === "fr") return held.replace(/ (?=[;:?!](?!\w))/g, GLUE);
  return language === "en" ? held.replace(/(\d) (?=[ap]m\b)/g, `$1${GLUE}`) : held;
};

const said = (things) => things.filter(Boolean);

/** Between two sentences: Chinese parts them by their full stop alone. */
export const betweenIn = (language) => (language === "zh" ? "" : " ");
export const sentencesIn = (language, sentences) => said(sentences).join(betweenIn(language));

const STOPS = { zh: "。", hi: "।" };
/** A sentence whose words end without a full stop, given its language's own. */
export const endedIn = (language, text) => `${text}${STOPS[language] || "."}`;

/** What a semicolon parts, whose own parts may hold commas. */
export const semicolonIn = (language) => ({ fr: `${GLUE}; `, zh: "；" })[language] || "; ";
export const apartIn = (language, things) => said(things).join(semicolonIn(language));

const LATIN = "[\\d\\p{Script=Latin}]";
const [ENDS_LATIN, STARTS_LATIN] = [new RegExp(`${LATIN}$`, "u"), new RegExp(`^${LATIN}`, "u")];
/** « a, b et c »; Chinese sets its « and » a space apart from a figure or a name in Latin letters. */
export const listedIn = (language, things) => {
  const parts = new Intl.ListFormat(localeOf(language), { type: "conjunction" }).formatToParts(things);
  return parts
    .map(({ type, value }, k) => (language !== "zh" || type === "element" || value !== "和" ? value : `${ENDS_LATIN.test(parts[k - 1].value) ? " " : ""}${value}${STARTS_LATIN.test(parts[k + 1].value) ? " " : ""}`))
    .join("");
};

/** A sentence's own capital. */
export const capitalIn = (language, text) => text.charAt(0).toLocaleUpperCase(localeOf(language)) + text.slice(1);
