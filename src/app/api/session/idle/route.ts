import { currentStaffSession, idleRemainingMs } from "@/server/actor";

/**
 * Read-only idle status for the staff idle timer. It never records activity, so
 * polling it cannot keep a session alive.
 */
export async function GET() {
  const state = await currentStaffSession();
  const body = !state
    ? { state: "signed-out" as const, remainingMs: 0 }
    : state.locked
      ? { state: "locked" as const, remainingMs: 0 }
      : { state: "active" as const, remainingMs: idleRemainingMs(state.lastActivityAt) };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
