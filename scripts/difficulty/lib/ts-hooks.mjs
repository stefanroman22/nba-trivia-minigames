// Loader hooks for ts-imports.mjs: src/ imports without an extension, pictures and styles as empty values, and TypeScript
// turned into JavaScript with the project's own compiler (GitHub's lint job runs Node 20, which cannot read .ts itself).
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import ts from "typescript";

export async function resolve(spec, ctx, next) {
  if (/^\.\.?\//.test(spec) && !/\.[cm]?[jt]sx?$/.test(spec) && ctx.parentURL?.includes("/src/")) {
    const url = new URL(spec, ctx.parentURL);
    if (/\.(jpe?g|png|svg|webp|css)$/.test(spec)) return { url: url.href, format: "module", shortCircuit: true };
    const ext = [".ts", ".tsx", "/index.ts", "/index.tsx"].find((e) => existsSync(new URL(url.href + e)));
    if (ext) return next(spec + ext, ctx);
  }
  return next(spec, ctx);
}

export async function load(url, ctx, next) {
  if (!url.includes("/src/")) return next(url, ctx);
  if (/\.(jpe?g|png|svg|webp|css)$/.test(url)) return { format: "module", source: 'export default { src: "" };', shortCircuit: true };
  if (!/\.tsx?$/.test(url)) return next(url, ctx);
  const { outputText } = ts.transpileModule(await readFile(new URL(url), "utf8"), {
    fileName: new URL(url).pathname,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  return { format: "module", source: outputText, shortCircuit: true };
}
