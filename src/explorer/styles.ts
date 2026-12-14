import { THEME } from "../platform-style";

/** Propriétés que la feuille de Staffbase pose sur tout `<button>` : le widget les redéclare toutes. */
export const RESET_PROPERTIES = ["width", "margin", "display", "position", "font-size", "line-height", "padding", "background", "border", "color"] as const;

const PRIMARY = `var(--sb-background-button-primary-vivid, ${THEME.link})`;
const CRITICAL = "var(--sb-background-button-critical-vivid, #A32D2D)";

/**
 * Staffbase injecte dans la shadow root une feuille qui donne à tout `button` `width:90%`, un fond bleu et
 * un fond bleu au survol, au focus et à l'activation (spécificité jusqu'à (0,2,1), ordre des feuilles non
 * maîtrisé) : d'où `!important` partout, y compris sur les variantes. Fond gris au focus clavier seulement :
 * à l'ouverture d'une fenêtre, le navigateur donne le focus à son premier bouton.
 */
export const BUTTON_CSS = `
.dex-btn{width:auto!important;min-width:32px!important;min-height:32px!important;margin:0!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;position:static!important;font-size:inherit!important;line-height:inherit!important;padding:4px 12px!important;background:transparent!important;border:1px solid ${THEME.divider}!important;border-radius:6px!important;color:inherit!important;font-family:inherit;cursor:pointer;box-sizing:border-box}
.dex-btn:hover,.dex-btn:focus-visible,.dex-btn:active{background:${THEME.hover}!important}
.dex-btn:disabled{opacity:.5;cursor:default}
.dex-btn:has(:disabled){opacity:.5;pointer-events:none}
.dex-btn:focus-visible,.dex-btn:has(:focus-visible){outline:2px solid ${THEME.link};outline-offset:1px}
.dex-folder,.dex-crumb{border:0!important;justify-content:flex-start!important;text-align:left}
.dex-folder{width:100%!important;min-width:0!important;flex:1;gap:12px;display:flex!important;padding:8px 6px!important}
.dex-crumb{padding:2px 6px!important;color:${THEME.link}!important}
.dex-primary,.dex-primary:hover,.dex-primary:focus,.dex-primary:active{background:${PRIMARY}!important;border-color:transparent!important;color:var(--sb-text-button-primary-vivid, #fff)!important}
.dex-danger,.dex-danger:hover,.dex-danger:focus,.dex-danger:active{background:${CRITICAL}!important;border-color:transparent!important;color:var(--sb-text-button-critical-vivid, #fff)!important}
.dex-menu .dex-btn,.dex-list .dex-btn{display:flex!important;width:100%!important;justify-content:flex-start!important;border:0!important;text-align:left}
`;
