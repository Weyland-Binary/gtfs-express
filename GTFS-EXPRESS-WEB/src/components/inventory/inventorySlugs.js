/**
 * The inventory as the address names it: the list shown (`?liste=`, in French like the router's other slugs) and its
 * view (search, sort, filters, scope, line, agency, service), so a reload, a link or Back reopens the list as it was.
 */
export const KIND_SLUGS = Object.freeze({ routes: "lignes", stops: "arrets", trips: "courses", shapes: "traces", services: "calendriers", agencies: "exploitants" });
export const LIST_PARAM = "liste";
export const VIEW_PARAMS = Object.freeze({ q: "recherche", sort: "tri", filters: "filtres", scope: "portee", route: "liste-ligne", agency: "liste-exploitant", service: "liste-calendrier" });
export const LIST_PARAMS = Object.freeze([LIST_PARAM, ...Object.values(VIEW_PARAMS)]);
export const SCOPES = Object.freeze(["boarding", "stations", "all"]);
const DEFAULT_SCOPE = "boarding";

export const kindOfSlug = (slug) => Object.keys(KIND_SLUGS).find((k) => KIND_SLUGS[k] === slug) || null;

/** The list's view as the address holds it; an agency may be named by an empty id. */
export const viewOfSearch = (search) => {
  const p = new URLSearchParams(search);
  const [key, dir] = String(p.get(VIEW_PARAMS.sort) || "").split(".");
  const scope = p.get(VIEW_PARAMS.scope);
  return {
    q: p.get(VIEW_PARAMS.q) || "",
    sort: key ? { key, dir: dir === "desc" ? "desc" : "asc" } : { key: "default", dir: "asc" },
    filters: String(p.get(VIEW_PARAMS.filters) || "")
      .split(",")
      .filter(Boolean),
    scope: SCOPES.includes(scope) ? scope : DEFAULT_SCOPE,
    route: p.get(VIEW_PARAMS.route) || "",
    agency: p.has(VIEW_PARAMS.agency) ? p.get(VIEW_PARAMS.agency) : null,
    service: p.get(VIEW_PARAMS.service) || "",
  };
};

/** `search` with the list's view written in it, a value left at its default left out. */
export const searchWithView = (search, view) => {
  const p = new URLSearchParams(search);
  const put = (name, value) => (value ? p.set(name, value) : p.delete(name));
  put(VIEW_PARAMS.q, view.q || "");
  put(VIEW_PARAMS.sort, view.sort && view.sort.key !== "default" ? `${view.sort.key}.${view.sort.dir}` : "");
  put(VIEW_PARAMS.filters, (view.filters || []).join(","));
  put(VIEW_PARAMS.scope, view.scope && view.scope !== DEFAULT_SCOPE ? view.scope : "");
  put(VIEW_PARAMS.route, view.route || "");
  put(VIEW_PARAMS.service, view.service || "");
  if (view.agency != null) p.set(VIEW_PARAMS.agency, view.agency);
  else p.delete(VIEW_PARAMS.agency);
  const s = p.toString();
  return s ? `?${s}` : "";
};
