import { test } from "node:test";
import assert from "node:assert/strict";
import { offBrand } from "./brand.ts";

test("offBrand catches Texas Sports Academy in its usual spellings, and nothing else", () => {
  for (const t of ["Why families choose Texas Sports Academy", "texas sports academy", "TexasSportsAcademy", "the TSA campus", "TSA"]) assert.equal(offBrand(t), true, t);
  for (const t of ["Alpha Sports Academy Online", "Alpha School", "Sports Academy", "tsavo", "status", null, ""]) assert.equal(offBrand(t), false, String(t));
});
