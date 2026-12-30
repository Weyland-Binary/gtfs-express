/**
 * The text a search compares: lowercase, accents removed, so « ecole » finds « École » and « hotel » « Hôtel », a
 * no-break space read as the one typed.
 * The web folds what it filters the same way (src/utils/searchText.js there).
 */

"use strict";

const foldText = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[\u00a0\u202f]/g, " ")
    .toLowerCase();

module.exports = { foldText };
