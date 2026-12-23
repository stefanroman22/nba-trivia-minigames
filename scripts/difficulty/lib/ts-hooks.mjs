// Loader hooks for ts-imports.mjs: src/ imports without an extension, and TypeScript turned into JavaScript with the
// project's own compiler (GitHub's lint job runs Node 20, which cannot read .ts itself).
import { readFile } from "node:fs/promises";
import ts from "typescript";

export async function resolve(spec, ctx, next) {
  if (/^\.\.?\//.test(spec) && !/\.[cm]?[jt]s$/.test(spec) && ctx.parentURL?.includes("/src/")) return next(`${spec}.ts`, ctx);
  return next(spec, ctx);
}

export async function load(url, ctx, next) {
  if (!url.includes("/src/") || !url.endsWith(".ts")) return next(url, ctx);
  const { outputText } = ts.transpileModule(await readFile(new URL(url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return { format: "module", source: outputText, shortCircuit: true };
}
