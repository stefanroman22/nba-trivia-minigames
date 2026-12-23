// Lets plain Node import TypeScript files of src/ (pictures come back empty): await src("utils/gameContext.ts").
import { register } from "node:module";

register("./ts-hooks.mjs", import.meta.url);
export const src = (path) => import(new URL(`../../../src/${path}`, import.meta.url));
