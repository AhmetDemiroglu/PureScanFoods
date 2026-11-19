// Kullanım: node --experimental-strip-types --import ./lib/engine/__tests__/_register.mjs --test lib/engine/__tests__/*.test.mjs
import { register } from "node:module";
register("./_resolve.mjs", import.meta.url);
