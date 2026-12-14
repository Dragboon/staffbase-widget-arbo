/*!
 * Copyright 2026, Staffbase SE and contributors.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * Habillage autour du widget : la plateforme enveloppe chaque bloc custom
 * (carte, bordure, ombre, coins arrondis) et le rend dans une shadow root,
 * où les styles de la page ne s'appliquent pas (seules les variables CSS du
 * thème s'y héritent). Tout est fait par style inline, limité à ce bloc :
 * si la plateforme change sa structure, l'habillage réapparaît simplement.
 */

/** Wrapper light DOM d'un bloc custom dans la page. */
const BLOCK_REGION_SELECTOR = '[data-c13y-region="custom-block"]';

/**
 * Nombre maximal d'ancêtres examinés au-dessus du widget. Relevé sur une
 * vraie page : le wrapper décoré du bloc est à 13 niveaux (le widget est
 * rendu dans une page imbriquée, dans la shadow root de <sb-custom-block>).
 */
const MAX_DEPTH = 30;

/** Ancêtres de `start`, en traversant les shadow roots, du plus proche au plus lointain, sans `body` ni `html`. */
export const ancestorChain = (start: Element, max = MAX_DEPTH): HTMLElement[] => {
  const chain: HTMLElement[] = [];
  let node: Element | null = start;
  while (node && chain.length < max) {
    const parent: Element | null =
      node.parentElement ?? (node.getRootNode() instanceof ShadowRoot ? (node.getRootNode() as ShadowRoot).host : null);
    if (!parent || parent === document.body || parent === document.documentElement) {
      break;
    }
    chain.push(parent as HTMLElement);
    node = parent;
  }
  return chain;
};

/** Carte d'un bloc (doc Staffbase, sélecteurs `data-c13y-*`). */
const CARD_SELECTOR = '[data-c13y-component="card"]';

const hasBranding = (el: Element): boolean =>
  el.matches(CARD_SELECTOR) || Array.from(el.classList).some((c) => c.startsWith("designer-branding"));

/**
 * Styles retirés, en `!important` : la plateforme peut poser sa bordure avec
 * `!important`, qu'un style inline ordinaire ne bat pas (un style inline
 * `!important` l'emporte sur toute feuille de style).
 */
const STRIPPED: [string, string][] = [
  ["border", "0 none"],
  ["box-shadow", "none"],
  ["border-radius", "0px"],
  ["outline", "none"],
];

export const strip = (el: HTMLElement): void => {
  for (const [property, value] of STRIPPED) {
    el.style.setProperty(property, value, "important");
  }
};

/**
 * Retire bordure, ombre et coins arrondis autour du bloc :
 * - si un wrapper de bloc (`data-c13y-region="custom-block"`) est trouvé, sur
 *   tous les éléments entre le widget et le wrapper le PLUS EXTÉRIEUR inclus.
 *   Sur une vraie page il y en a deux : un wrapper intérieur sans décoration
 *   (page imbriquée dans la shadow root de <sb-custom-block>) et le wrapper
 *   extérieur, qui porte `designer-branding-shadow` / `-border-radius`. Tous
 *   n'enveloppent que ce bloc ;
 * - sinon, seulement sur les ancêtres portant une classe `designer-branding-*`
 *   (on ne touche pas à la mise en page de la page).
 */
export const stripBlockDecoration = (widget: Element): void => {
  const chain = ancestorChain(widget);
  let regionIndex = -1;
  chain.forEach((el, index) => {
    if (el.matches(BLOCK_REGION_SELECTOR)) {
      regionIndex = index;
    }
  });
  if (regionIndex >= 0) {
    chain.slice(0, regionIndex + 1).forEach(strip);
    return;
  }
  chain.filter(hasBranding).forEach(strip);
};

/**
 * Typographie du texte courant (« body ») et couleur du texte, lues dans les
 * variables CSS du thème Staffbase (réglées dans le backoffice). Les
 * variables CSS s'héritent à travers la shadow root, contrairement aux
 * styles de la page : `var(--variable, repli)` prend la valeur du thème si
 * elle est définie, sinon la valeur de repli.
 *
 * Ordre : variables `--designer-*` / `--sb-*` de la nouvelle UX (relevées sur
 * une vraie plateforme en décembre 2026), puis variables `legacy`, qui y
 * sont vides mais peuvent exister ailleurs, puis valeur fixe.
 */
export const TYPOGRAPHY: Record<string, string> = {
  color: "var(--sb-text-color-neutral-strong, var(--sb-color-legacy-text-color, #000000))",
  "font-family": "var(--designer-body-font-family, var(--sb-typography-body-font-family, Avenir, sans-serif))",
  "font-size": "var(--designer-body-font-size, var(--sb-typography-body-font-size, 16px))",
  "font-weight": "var(--designer-body-font-weight, var(--sb-typography-body-font-weight, 400))",
  "line-height": "var(--designer-body-line-height, var(--sb-typography-body-line-height, 26px))",
};

/** Couleurs et titre du thème, même principe de repli. */
export const THEME = {
  link: "var(--designer-link-color, var(--sb-link-text-color-primary, var(--sb-color-legacy-link-color, #1a5d5b)))",
  linkDecoration: "var(--designer-link-text-decoration, none)",
  muted: "var(--sb-text-color-neutral-medium, rgba(0, 0, 0, 0.6))",
  divider: "var(--sb-border-color-neutral-weak, rgba(0, 0, 0, 0.08))",
  hover: "var(--sb-background-color-neutral-weak, rgba(0, 0, 0, 0.04))",
  heading: {
    fontFamily: "var(--designer-title-small-font-family, inherit)",
    fontSize: "var(--designer-title-small-font-size, 1.15em)",
    fontWeight: "var(--designer-title-small-font-weight, 600)",
    lineHeight: "var(--designer-title-small-line-height, normal)",
  },
};

/** Applique au conteneur du widget la typographie et la couleur du thème. */
export const applyThemeTypography = (target: HTMLElement): void => {
  for (const [property, value] of Object.entries(TYPOGRAPHY)) {
    target.style.setProperty(property, value);
  }
};

/**
 * Même typographie, en style React posé directement sur l'élément du texte :
 * un style inline sur l'élément lui-même l'emporte sur une règle de la
 * plateforme qui ciblerait les `div` de la shadow root (ce qu'un style
 * simplement hérité du conteneur ne garantit pas).
 */
export const TEXT_STYLE = {
  color: TYPOGRAPHY.color,
  fontFamily: TYPOGRAPHY["font-family"],
  fontSize: TYPOGRAPHY["font-size"],
  fontWeight: TYPOGRAPHY["font-weight"],
  lineHeight: TYPOGRAPHY["line-height"],
};
