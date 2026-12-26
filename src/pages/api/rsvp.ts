import type { APIRoute } from "astro";

import { getEnv, waitUntil } from "../../lib/env";
import { isSameOriginRequest, redirect } from "../../lib/http";
import { notifyRsvpChange } from "../../lib/rsvp-notify";
import { submitRsvp } from "../../lib/rsvp-submit";

/**
 * Saves the RSVP (PP-15), then emails the guest and the couple on a real change
 * (PP-16). Session-gated by the middleware; the invitation comes from the
 * session (email or invitation link), so an admin without an invitation gets
 * `error=invitacion`. A plain form POST redirects back to /rsvp, so the flow
 * works without JavaScript.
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

  const invitationId = session.invitationId;
  if (invitationId === null) return back({ error: "invitacion" });

  const form = await request.formData().catch(() => null);
  const env = getEnv();

  // The drinks pills and the free-text "otra marca o copa" go into one field.
  const drinkPills = (form?.getAll("drinks") ?? []).map(String);
  const drinksOther = String(form?.get("drinksOther") ?? "").trim();
  const drinks = [...drinkPills, ...(drinksOther === "" ? [] : [drinksOther])].join(", ");

  const result = await submitRsvp(
    env.DB,
    invitationId,
    form?.get("attending") ?? null,
    form?.getAll("attendee") ?? [],
    {
      allergies: (form?.getAll("allergy") ?? []).map(String),
      intolerances: (form?.getAll("intolerance") ?? []).map(String),
      diet: (form?.getAll("diet") ?? []).map(String),
      details: form?.get("dietaryDetails")?.toString() ?? "",
    },
    {
      drinks,
      song: form?.get("song")?.toString() ?? null,
      message: form?.get("message")?.toString() ?? null,
    },
  );
  if (!result.ok) return back({ error: result.error });

  waitUntil(
    notifyRsvpChange(env, invitationId, result.previous, result.next, import.meta.env.DEV).catch(
      (error: unknown) => console.error("[rsvp] notification failed", error),
    ),
  );
  return back({ guardado: "1" });
};
