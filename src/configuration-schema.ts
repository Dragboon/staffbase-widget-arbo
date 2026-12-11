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

import { UiSchema } from "@rjsf/utils";
import { JSONSchema7 } from "json-schema";

/** Chemin du premier dossier affiché (ex. /RH/Contrats). Vide : tous les dossiers visibles. */
export const ROOT_PATH_ATTR = "root-path";
/** Titre affiché au-dessus de l'arbre. Vide : nom du dossier racine. "-" : aucun titre. */
export const HEADING_ATTR = "heading";
/** Tri des fichiers : "name" (nom, défaut) ou "recent" (plus récents d'abord). */
export const SORT_ATTR = "sort";
/** "true" : affiche la taille et la date de chaque fichier. */
export const SHOW_DETAILS_ATTR = "show-details";
/** "true" : permet la gestion des fichiers aux personnes qui ont accès aux Fichiers dans Studio. */
export const ALLOW_EDIT_ATTR = "allow-edit";

/** Attributs déclarés : exactement les champs du formulaire. */
export const WIDGET_ATTRIBUTES = [ROOT_PATH_ATTR, HEADING_ATTR, SORT_ATTR, SHOW_DETAILS_ATTR, ALLOW_EDIT_ATTR];

/**
 * Formulaire de configuration du bloc dans Studio (react-jsonschema-form).
 * Pas de `title` comme nom d'attribut : il entrerait en conflit avec
 * l'attribut HTML natif `title` (infobulle sur tout le bloc).
 */
export const configurationSchema: JSONSchema7 = {
  type: "object",
  properties: {
    [ROOT_PATH_ATTR]: {
      type: "string",
      title: "Dossier racine",
      description: "Chemin du premier dossier affiché, par ex. /RH/Contrats. Vide : tous les dossiers visibles.",
    },
    [HEADING_ATTR]: {
      type: "string",
      title: "Titre",
      description: "Si le champ est vide, le nom du dossier racine est affiché. Saisir « - » pour n'afficher aucun titre.",
    },
    [SORT_ATTR]: {
      type: "string",
      title: "Tri des fichiers",
      oneOf: [
        { const: "name", title: "Par nom" },
        { const: "recent", title: "Les plus récents d'abord" },
      ],
      default: "name",
    },
    [SHOW_DETAILS_ATTR]: {
      type: "boolean",
      title: "Afficher la taille et la date",
      default: true,
    },
    [ALLOW_EDIT_ATTR]: {
      type: "boolean",
      title: "Permettre la gestion",
      description: "Réservé aux personnes qui ont accès aux Fichiers dans Studio.",
      default: true,
    },
  },
};

export const uiSchema: UiSchema = {
  "ui:order": WIDGET_ATTRIBUTES,
};
