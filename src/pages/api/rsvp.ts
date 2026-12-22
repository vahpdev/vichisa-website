import type { APIRoute } from "astro";

import { findActiveInvitationId } from "../../lib/auth/invitations";
import { getEnv } from "../../lib/env";
import { isSameOriginRequest, redirect } from "../../lib/http";
import { parseAttendees, rsvpOpen, saveRsvp } from "../../lib/rsvp";

/**
 * Saves the RSVP (PP-15). Session-gated by the middleware; the invitation is
 * resolved from the guest's email, so an admin without an invitation gets
 * `error=invitacion`. A plain form POST redirects back to /rsvp with the
 * outcome, so the flow works without JavaScript.
 */
export const POST: APIRoute = async ({ request, url, locals }) => {
  const back = (params: Record<string, string>) => {
    const target = new URL("/rsvp", url);
    for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
    return redirect(`${target.pathname}${target.search}`);
  };

  const session = locals.session;
  if (!session) return back({ error: "sesion" });
  if (!isSameOriginRequest(request)) return back({ error: "origen" });
  if (!rsvpOpen()) return back({ error: "cerrado" });

  const env = getEnv();
  const invitationId = await findActiveInvitationId(env.DB, session.email);
  if (invitationId === null) return back({ error: "invitacion" });

  const form = await request.formData().catch(() => null);
  const attendingRaw = form?.get("attending");
  const attending = attendingRaw === "si" ? true : attendingRaw === "no" ? false : null;
  if (attending === null) return back({ error: "asistencia" });

  let attendees: string[] = [];
  if (attending) {
    attendees = parseAttendees((form?.getAll("attendee") ?? []).map(String));
    if (attendees.length === 0) return back({ error: "nadie" });

    const invitation = await env.DB.prepare("SELECT max_seats FROM invitations WHERE id = ?1")
      .bind(invitationId)
      .first<{ max_seats: number }>();
    const maxSeats = invitation?.max_seats ?? 1;
    if (attendees.length > maxSeats) return back({ error: "plazas" });
  }

  await saveRsvp(env.DB, invitationId, attending, attendees);
  return back({ guardado: "1" });
};
