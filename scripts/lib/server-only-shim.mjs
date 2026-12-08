// Lets maintenance scripts load server modules outside Next.js: the "server-only"
// guard package throws unless bundled for the server, so it is resolved to an
// empty module here. Used via `tsx --import ./scripts/lib/server-only-shim.mjs`.
import { registerHooks } from "node:module";

const empty = new URL("./empty.cjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: empty, format: "commonjs", shortCircuit: true };
    return next(specifier, context);
  },
});
