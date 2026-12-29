import type { APIRoute } from "astro";

import { issueCode } from "../../../lib/auth/codes";
import { isAdminEmail, parseAdminEmails } from "../../../lib/auth/admin";
import { normalizeEmail } from "../../../lib/auth/email";
import { findActiveInvitationId } from "../../../lib/auth/invitations";
import { getEnv, requireSessionSecret } from "../../../lib/env";
import { isSameOriginRequest, json } from "../../../lib/http";

/**
 * Development-only helper: issues a fresh login code for an address and
 * returns it in plain text, so nobody has to dig through `astro dev logs` to
 * find the code while testing the flow.
 *
 * The route answers 404 in a production build (`import.meta.env.DEV` is
 * false), so it is not reachable on vichisa.com. It is also not in the
 * middleware's public allowlist, so even in development it needs the
 * same-origin check like every other write.
 */
export const POST: APIRoute = async ({ request, url }) => {
  if (!import.meta.env.DEV) return new Response(null, { status: 404 });
  if (!isSameOriginRequest(request)) return json({ error: "origen inválido" }, 403);

  const env = getEnv();
  const form = await request.formData().catch(() => null);
  const email = normalizeEmail(form?.get("email") ?? url.searchParams.get("email"));

  if (email.length === 0) {
    return json({ error: "falta el correo" }, 400);
  }

  try {
    const secret = requireSessionSecret(env);
    const isAdmin = isAdminEmail(email, parseAdminEmails(env.ADMIN_EMAILS));
    const invitationId = await findActiveInvitationId(env.DB, email);
    const known = invitationId !== null || isAdmin;

    if (!known) {
      return json({ email, known: false, error: "esa dirección no está en la lista" }, 404);
    }

    const { code, expiresAt } = await issueCode(env.DB, secret, email);
    console.log(`[dev] código de ${email}: ${code}`);
    return json({ email, known: true, code, expiresAt });
  } catch (error) {
    console.error("[dev] no se pudo emitir el código", error);
    return json({ error: "no se pudo emitir el código" }, 500);
  }
};
