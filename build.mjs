// Builds main.js (what index.html loads) from main.ts by stripping the
// TypeScript types with Node's own standard library. Nothing to install.
//   node build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const src = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
const js = stripTypeScriptTypes(src, { mode: "strip" });
writeFileSync(new URL("./main.js", import.meta.url), js);
console.log("main.js written:", js.length, "bytes");
