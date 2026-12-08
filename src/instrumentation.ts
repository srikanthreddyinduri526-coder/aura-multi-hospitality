/**
 * Runs once when a server instance starts, before it handles any request.
 * The configuration check lives in a Node.js-only module.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkConfigOrExit } = await import("./instrumentation-node");
    checkConfigOrExit();
  }
}
