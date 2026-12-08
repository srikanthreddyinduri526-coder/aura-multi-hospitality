import { validateRuntimeConfig } from "@/lib/runtime-config";

/**
 * Stops the process instead of serving traffic with guessed security settings,
 * for example APP_ENV=prod or a missing production secret.
 */
export function checkConfigOrExit(): void {
  const problems = validateRuntimeConfig(process.env);
  if (problems.length === 0) return;
  console.error("[tessera] Refusing to start: invalid configuration.\n" + problems.map((p) => `  - ${p}`).join("\n"));
  process.exit(1);
}
