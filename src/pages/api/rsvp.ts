import type { APIRoute } from "astro";

import { getEnv, waitUntil } from "../../lib/env";
import { isSameOriginRequest, redirect } from "../../lib/http";
import { notifyRsvpChange } from "../../lib/rsvp-notify";
import { submitRsvp } from "../../lib/rsvp-submit";

/**
 * Saves the RSVP (PP-15), then emails the guest and the couple on a real change
 * (PP-16). Session-gated by the middleware; the invitation comes from the
 * session (email or invitation link), so an admin without an invitation gets
 * `error=invitacion`. A plain form POST redirects back to the RSVP section, so
 * the flow works without JavaScript.
 */
export const POST: APIRoute = async ({ request, url, locals }) => {
  const back = (params: Record<string, string>) => {
    // The answer goes back to the RSVP section, which is served on its own
    // path too, so the query stays readable.
    const target = new URL("/rsvp", url);
    for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
    return redirect(`${target.pathname}${target.search}`);
  };

  const session = locals.session;
  if (!session) return back({ error: "sesion" });
  if (!isSameOriginRequest(request)) return back({ error: "origen" });

  const invitationId = session.invitationId;
  if (invitationId === null) return back({ error: "invitacion" });

  const form = await request.formData().catch(() => null);
  const env = getEnv();
  const result = await submitRsvp(
    env.DB,
    invitationId,
    form?.get("attending") ?? null,
    form?.getAll("attendee") ?? [],
    form?.get("dietaryNotes") ?? null,
  );
  if (!result.ok) return back({ error: result.error });

  waitUntil(
    notifyRsvpChange(env, invitationId, result.previous, result.next, import.meta.env.DEV).catch(
      (error: unknown) => console.error("[rsvp] notification failed", error),
    ),
  );
  return back({ guardado: "1" });
};
