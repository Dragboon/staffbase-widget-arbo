/**
 * Résolution de l'ID de la page courante depuis l'élément du widget.
 *
 * Dans la nouvelle UX Staffbase, le widget est rendu à l'intérieur d'une
 * shadow root, et l'attribut `data-installation-id` est posé sur la balise
 * `<html>` de l'app : `closest()` seul ne traverse pas les frontières de
 * shadow root et ne le verrait jamais.
 *
 * On remonte donc les ancêtres en traversant chaque shadow root vers son
 * host, jusqu'au DOM light, où un `closest()` final cherche jusqu'au document.
 */
export function resolveInstallationId(start: HTMLElement): string | undefined {
  let node: Element | null = start;
  while (node) {
    const hit = node.closest("[data-installation-id]");
    if (hit) {
      return hit.getAttribute("data-installation-id") ?? undefined;
    }
    const root = node.getRootNode();
    if (root instanceof ShadowRoot) {
      node = root.host;
    } else {
      // DOM light : closest a déjà cherché jusqu'au document
      return undefined;
    }
  }
  return undefined;
}

/**
 * Repli : ID de page (ObjectId, 24 caractères hexadécimaux) lu dans le chemin
 * de l'URL, ex. `/content/page/6afc78e4000e7511c05ac171`. Sert quand
 * `data-installation-id` est absent du DOM. Un segment `/page/<id>` est
 * préféré ; sinon le dernier segment au format ObjectId.
 */
export function pageIdFromPath(pathname: string): string | undefined {
  const explicit = /\/pages?\/([0-9a-f]{24})(?=\/|$)/i.exec(pathname);
  if (explicit) {
    return explicit[1];
  }
  const segments = pathname.split("/").filter((s) => /^[0-9a-f]{24}$/i.test(s));
  return segments.length > 0 ? segments[segments.length - 1] : undefined;
}

/** Un ID de page Staffbase est un ObjectId : 24 caractères hexadécimaux. */
export const isObjectId = (value: string | undefined | null): value is string =>
  typeof value === "string" && /^[0-9a-f]{24}$/i.test(value);

/**
 * ID de la page courante : attribut DOM d'abord, URL ensuite. Seul un
 * ObjectId est accepté : la valeur est insérée dans le chemin de l'appel API
 * (`/api/pages/{id}`), une valeur arbitraire (« ../ », « ? ») pourrait viser
 * un autre endpoint avec les cookies du lecteur.
 */
export function resolvePageId(start: HTMLElement): string | undefined {
  const fromDom = resolveInstallationId(start);
  if (isObjectId(fromDom)) {
    return fromDom;
  }
  return pageIdFromPath(window.location.pathname);
}

/**
 * Langue de la page courante, par ordre de priorité :
 *   1. langue du contenu fournie par la plateforme (`contentLanguage`,
 *      attribut `content-language`) — vide en production à ce jour ;
 *   2. attribut `lang` de la balise `<html>` de l'app.
 * Chaîne vide si aucune n'est connue (le widget s'affiche alors en français).
 */
export function resolvePageLanguage(start: HTMLElement & { contentLanguage?: string }): string {
  const candidates = [
    start.contentLanguage,
    start.getAttribute("content-language"),
    document.documentElement.getAttribute("lang"),
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim() !== "") {
      return candidate.trim();
    }
  }
  return "";
}
