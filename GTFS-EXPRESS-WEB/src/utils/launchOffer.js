import { formatYmd } from "./formatDate";

/** The licence's launch price as the server states it (GET /config/plans, the « pro » plan's `launch`). */
export const launchOf = (pro) => {
  const offer = Boolean(pro && pro.launch && pro.launch.offer);
  return { offer, until: offer ? pro.launch.until || null : null };
};

/** « Tarif de lancement jusqu'au 31 mars 2027 ». */
export const launchUntilText = (t, until, language) => t("licence.launchUntil", { date: formatYmd(String(until).replace(/-/g, ""), language || "fr", "long") || until });

/** The note under the yearly price: the launch said (and its last day when announced), else per account. */
export const priceNoteOf = (t, launch, language) =>
  launch.until ? `${launchUntilText(t, launch.until, language)} · ${t("licence.priceNote.plain")}` : t(launch.offer ? "licence.priceNote.launch" : "licence.priceNote.plain");
