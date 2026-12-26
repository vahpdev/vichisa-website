import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { notifyRsvpChange, rsvpChangeKind, rsvpFingerprint } from "../src/lib/rsvp-notify";
import type { RsvpState } from "../src/lib/rsvp";
import { mockOutbound, restoreFetch, type SentEmail } from "./helpers";

const sentEmails: SentEmail[] = [];
beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});
afterEach(() => restoreFetch());

const PENDING: RsvpState = {
  attending: null,
  attendees: [],
  dietaryNotes: null,
  drinks: null,
  song: null,
  message: null,
};
const YES: RsvpState = {
  attending: true,
  attendees: ["Ana", "Pedro"],
  dietaryNotes: null,
  drinks: null,
  song: null,
  message: null,
};
const NO: RsvpState = {
  attending: false,
  attendees: [],
  dietaryNotes: null,
  drinks: null,
  song: null,
  message: null,
};

async function seedInvitation(emails: string[] = ["ana@example.com", "pedro@example.com"]) {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active) VALUES (1, 'Pareja <Prueba>', 2, 1)",
  ).run();
  for (const email of emails) {
    await env.DB.prepare("INSERT INTO invitation_emails (email, invitation_id) VALUES (?1, 1)")
      .bind(email)
      .run();
  }
}

describe("rsvp change detection", () => {
  it("classifies new, updated and cancelled answers and ignores no-ops", () => {
    expect(rsvpChangeKind(PENDING, YES)).toBe("nueva");
    expect(rsvpChangeKind(YES, NO)).toBe("cancelada");
    expect(
      rsvpChangeKind(YES, { ...YES, attendees: ["Ana"] }),
    ).toBe("actualizada");
    expect(rsvpChangeKind(NO, YES)).toBe("actualizada");
    expect(rsvpChangeKind(YES, YES)).toBeNull();
  });

  it("treats a reordered checklist as the same answer", () => {
    expect(rsvpFingerprint(YES)).toBe(
      rsvpFingerprint({ ...YES, attendees: ["Pedro", "Ana"] }),
    );
  });

  it("treats dietary-only edits as changes and keeps the legacy no-notes fingerprint", () => {
    const withNotes: RsvpState = { ...YES, dietaryNotes: "Frutos secos" };
    expect(rsvpFingerprint(YES)).toBe("si:Ana|Pedro");
    expect(rsvpChangeKind(YES, withNotes)).toBe("actualizada");
    expect(rsvpChangeKind(withNotes, YES)).toBe("actualizada");
    expect(rsvpChangeKind(withNotes, withNotes)).toBeNull();
  });
});

describe("notifyRsvpChange", () => {
  it("emails the invitation and the couple once per real change", async () => {
    await seedInvitation();

    await notifyRsvpChange(env, 1, PENDING, YES, false);
    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[0]?.to).toEqual(["ana@example.com", "pedro@example.com"]);
    expect(sentEmails[0]?.text).toContain("Venís: Ana, Pedro.");
    expect(sentEmails[1]?.to).toEqual(["admin1@example.com", "admin2@example.com"]);
    expect(sentEmails[1]?.subject).toContain("Nueva respuesta");
    expect(sentEmails[1]?.text).toContain("Pareja <Prueba>");

    // Idempotent: the same save again must not duplicate either email.
    await notifyRsvpChange(env, 1, YES, YES, false);
    expect(sentEmails).toHaveLength(2);

    const edited: RsvpState = { ...YES, attendees: ["Ana"] };
    await notifyRsvpChange(env, 1, YES, edited, false);
    expect(sentEmails).toHaveLength(4);
    expect(sentEmails[3]?.subject).toContain("Respuesta actualizada");
  });

  it("notifies a cancellation, and a later yes again", async () => {
    await seedInvitation();
    await notifyRsvpChange(env, 1, PENDING, YES, false);
    await notifyRsvpChange(env, 1, YES, NO, false);
    expect(sentEmails).toHaveLength(4);
    expect(sentEmails[3]?.subject).toContain("Respuesta cancelada");

    // Not globally deduped by answer: returning to sí after a no is news.
    await notifyRsvpChange(env, 1, NO, YES, false);
    expect(sentEmails).toHaveLength(6);
  });

  it("skips the guest email when the invitation has no address", async () => {
    await seedInvitation([]);
    await notifyRsvpChange(env, 1, PENDING, YES, false);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.to).toEqual(["admin1@example.com", "admin2@example.com"]);
  });

  it("includes dietary notes only in the couple's email and escapes their HTML", async () => {
    await seedInvitation();
    const withNotes: RsvpState = {
      ...YES,
      dietaryNotes: "Frutos secos\nLactosa <script>alert(1)</script>",
    };
    await notifyRsvpChange(env, 1, PENDING, withNotes, false);

    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[0]?.text).not.toContain("Frutos secos");
    expect(sentEmails[0]?.html).not.toContain("Frutos secos");
    expect(sentEmails[1]?.text).toContain(
      "Alergias e intolerancias: Frutos secos\nLactosa <script>alert(1)</script>",
    );
    expect(sentEmails[1]?.html).toContain("Frutos secos<br>Lactosa &lt;script&gt;");
    expect(sentEmails[1]?.html).not.toContain("<script>alert(1)</script>");
  });

  it("escapes invitation labels and names in the HTML bodies", async () => {
    await seedInvitation();
    await notifyRsvpChange(
      env,
      1,
      PENDING,
      { ...YES, attendees: ["<img src=x onerror=alert(1)>"] },
      false,
    );
    expect(sentEmails[0]?.html).not.toContain("<img src=x");
    expect(sentEmails[0]?.html).toContain("&lt;img src=x");
    expect(sentEmails[0]?.html).toContain("Pareja &lt;Prueba&gt;");
  });
});
