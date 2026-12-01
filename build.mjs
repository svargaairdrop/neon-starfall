// build.mjs — strip the TypeScript types from main.ts into main.js using
// only Node's standard library (node:module stripTypeScriptTypes).
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "main.ts"), "utf8");
const js = stripTypeScriptTypes(source, { mode: "strip" });
writeFileSync(join(here, "main.js"), js);
console.log("wrote main.js", js.length, "bytes");
