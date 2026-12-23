// Lets plain Node (--experimental-strip-types) import files of src/ whose own imports have no extension.
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (/^\\.\\.?\\//.test(spec) && !/\\.[cm]?[jt]s$/.test(spec) && ctx.parentURL?.includes("/src/")) return next(spec + ".ts", ctx);
    return next(spec, ctx);
  }`));
export const src = (path) => import(new URL(`../../../src/${path}`, import.meta.url));
