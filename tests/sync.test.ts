import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runCsvImport } from "../src/lib/sync/import";
import { ADMIN, GUEST, loginAs, postForm, restoreFetch, seedGuest } from "./helpers";

/**
 * The import reads the published sheet over HTTPS; each test swaps `sheetBody`
 * and the fetch mock serves it for the configured SHEET_CSV_URL host. Every
 * test starts from an empty DB (migrations applied by tests/setup.ts).
 */
let sheetBody = "";
const realFetch = globalThis.fetch;

function mockSheet(): void {
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).hostname === "sheet.example.com") {
      return new Response(sheetBody, { status: 200 });
    }
    return realFetch(input, init);
  };
}

beforeEach(() => {
  sheetBody = "";
  mockSheet();
});
afterEach(() => restoreFetch());

/** Builds a sheet with CRLF endings, like the real Google export. */
function csv(...rows: string[]): string {
  return ["ID,Invitado,Correo,Plazas", ...rows].join("\r\n") + "\r\n";
}

interface InvitationRow {
  id: number;
  label: string;
  max_seats: number;
  active: number;
  source_key: string | null;
}
async function allInvitations(): Promise<InvitationRow[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, label, max_seats, active, source_key FROM invitations ORDER BY id",
  )
    .bind()
    .all<InvitationRow>();
  return results ?? [];
}
async function guestsFor(invitationId: number): Promise<{ name: string; is_primary: number }[]> {
  const { results } = await env.DB.prepare(
    "SELECT name, is_primary FROM guests WHERE invitation_id = ?1 ORDER BY id",
  )
    .bind(invitationId)
    .all<{ name: string; is_primary: number }>();
  return results ?? [];
}
async function emailsFor(invitationId: number): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "SELECT email FROM invitation_emails WHERE invitation_id = ?1 ORDER BY email",
  )
    .bind(invitationId)
    .all<{ email: string }>();
  return (results ?? []).map((r) => r.email);
}
async function lastSyncLog() {
  return env.DB.prepare(
    "SELECT rows, invitations, deactivated, source, filename, content_hash, actor, errors FROM sync_log ORDER BY id DESC LIMIT 1",
  )
    .bind()
    .first<{
      rows: number;
      invitations: number;
      deactivated: number | null;
      source: string | null;
      filename: string | null;
      content_hash: string | null;
      actor: string | null;
      errors: string | null;
    }>();
}

describe("csv import (runCsvImport)", () => {
  it("imports a simple sheet into invitations, guests and emails", async () => {
    sheetBody = csv("1,Isabel Pazo,isabel@example.com,1", "2,Vicente Hoyos,vicente@example.com,1");
    const summary = await runCsvImport(env, "cron");

    expect(summary.status).toBe("imported");
    expect(summary.rows).toBe(2);
    expect(summary.invitations).toBe(2);
    expect(summary.deactivated).toBe(0);
    expect(summary.errors).toEqual([]);

    const invitations = await allInvitations();
    expect(invitations).toHaveLength(2);
    expect(invitations[0]).toMatchObject({
      label: "Isabel Pazo",
      max_seats: 1,
      active: 1,
      source_key: "1",
    });
    expect(await guestsFor(invitations[0]!.id)).toEqual([{ name: "Isabel Pazo", is_primary: 1 }]);
    expect(await emailsFor(invitations[1]!.id)).toEqual(["vicente@example.com"]);

    const log = await lastSyncLog();
    expect(log).toMatchObject({
      rows: 2,
      invitations: 2,
      deactivated: 0,
      source: "sheet",
      filename: "invites.csv",
      actor: "cron",
    });
    expect(log?.content_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("groups rows that share an ID into one invitation, first row primary", async () => {
    sheetBody = csv(
      "3,María Núñez,mar@example.com,4",
      "3,Pedro Núñez,pedro@example.com,4",
      "3,Lucía Núñez,,4",
    );
    await runCsvImport(env, "cron");

    const invitations = await allInvitations();
    expect(invitations).toHaveLength(1);
    expect(invitations[0]).toMatchObject({ label: "María Núñez", max_seats: 4, source_key: "3" });

    const guests = await guestsFor(invitations[0]!.id);
    expect(guests).toEqual([
      { name: "María Núñez", is_primary: 1 },
      { name: "Pedro Núñez", is_primary: 0 },
      { name: "Lucía Núñez", is_primary: 0 },
    ]);
    // Lucía has no email; only the two valid addresses are stored.
    expect(await emailsFor(invitations[0]!.id)).toEqual(["mar@example.com", "pedro@example.com"]);
  });

  it("skips the run when the sheet content has not changed", async () => {
    sheetBody = csv("1,Isabel Pazo,isabel@example.com,1");
    const first = await runCsvImport(env, "cron");
    expect(first.status).toBe("imported");

    const second = await runCsvImport(env, "admin1@example.com");
    expect(second.status).toBe("skipped");
    expect(second.contentHash).toBe(first.contentHash);

    // No churn: still one invitation, and no extra sync_log row was written.
    expect(await allInvitations()).toHaveLength(1);
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM sync_log")
      .bind()
      .all<{ n: number }>();
    expect(results?.[0]?.n).toBe(1);
  });

  it("updates in place on re-import instead of duplicating", async () => {
    sheetBody = csv("1,Isabel Pazo,isabel@example.com,1");
    await runCsvImport(env, "cron");

    // Same group, changed label and seats -> forces a real re-import.
    sheetBody = csv("1,Isabel Pazo García,isabel@example.com,2");
    const second = await runCsvImport(env, "cron");
    expect(second.status).toBe("imported");

    const invitations = await allInvitations();
    expect(invitations).toHaveLength(1);
    expect(invitations[0]).toMatchObject({ label: "Isabel Pazo García", max_seats: 2 });
    expect(await guestsFor(invitations[0]!.id)).toEqual([
      { name: "Isabel Pazo García", is_primary: 1 },
    ]);
  });

  it("deactivates groups that vanish from the sheet, never deletes them", async () => {
    sheetBody = csv("1,Ana Sola,ana@example.com,1", "2,Borra Da,borra@example.com,1");
    await runCsvImport(env, "cron");
    expect(await allInvitations()).toHaveLength(2);

    // Second sheet drops group 2.
    sheetBody = csv("1,Ana Sola,ana@example.com,1");
    const summary = await runCsvImport(env, "cron");
    expect(summary.deactivated).toBe(1);

    const invitations = await allInvitations();
    expect(invitations).toHaveLength(2);
    const gone = invitations.find((i) => i.source_key === "2");
    expect(gone?.active).toBe(0);
    // Its guests and emails survive deactivation.
    expect(await guestsFor(gone!.id)).toEqual([{ name: "Borra Da", is_primary: 1 }]);
    expect(await emailsFor(gone!.id)).toEqual(["borra@example.com"]);

    const log = await lastSyncLog();
    expect(log?.deactivated).toBe(1);
  });

  it("reactivates a group that returns to the sheet", async () => {
    sheetBody = csv("1,Ana Sola,ana@example.com,1", "2,Borra Da,borra@example.com,1");
    await runCsvImport(env, "cron");
    sheetBody = csv("1,Ana Sola,ana@example.com,1");
    await runCsvImport(env, "cron");
    sheetBody = csv("1,Ana Sola,ana@example.com,1", "2,Borra Da,borra@example.com,1");
    await runCsvImport(env, "cron");

    const back = (await allInvitations()).find((i) => i.source_key === "2");
    expect(back?.active).toBe(1);
  });

  it("never touches manual invitations (NULL source_key)", async () => {
    await env.DB.prepare(
      "INSERT INTO invitations (label, max_seats, active, source_key) VALUES ('Manual', 2, 1, NULL)",
    )
      .bind()
      .run();

    sheetBody = csv("1,Ana Sola,ana@example.com,1");
    await runCsvImport(env, "cron");

    const manual = (await allInvitations()).find((i) => i.source_key === null);
    expect(manual?.active).toBe(1);
  });

  it("collects row errors and keeps importing", async () => {
    sheetBody = csv(
      "1,Ana Sola,ana@example.com,1",
      ",Sin Id,sinid@example.com,1", // missing ID -> skipped
      "2,,noname@example.com,1", // missing name -> skipped
      "3,Mal Correo,no-es-un-correo,1", // invalid email -> guest kept, email dropped
      "4,Plazas Mal,mal@example.com,dos", // invalid seats -> falls back
      "5,Uno,uno@example.com,2",
      "5,Otro,,3", // seats mismatch inside group 5
    );
    const summary = await runCsvImport(env, "cron");

    expect(summary.status).toBe("imported");
    // Groups imported: 1, 3, 4, 5 (2 and the missing-ID row were skipped).
    expect(summary.invitations).toBe(4);
    expect(summary.errors.length).toBeGreaterThanOrEqual(5);

    const invitations = await allInvitations();
    const byKey = new Map(invitations.map((i) => [i.source_key, i]));
    expect(byKey.has("2")).toBe(false);
    // Invalid email: guest exists but has no email.
    expect(await emailsFor(byKey.get("3")!.id)).toEqual([]);
    expect(await guestsFor(byKey.get("3")!.id)).toEqual([{ name: "Mal Correo", is_primary: 1 }]);
    // Invalid seats falls back to the member count.
    expect(byKey.get("4")?.max_seats).toBe(1);
    // Mismatched seats uses the first row's value.
    expect(byKey.get("5")?.max_seats).toBe(2);

    const log = await lastSyncLog();
    expect(log?.errors).toBeTruthy();
  });

  it("handles CRLF, accents, emoji and quoted commas", async () => {
    sheetBody = csv('7,"Núñez, Familia «Los 4» 🎉",fam@example.com,4');
    const summary = await runCsvImport(env, "cron");
    expect(summary.errors).toEqual([]);

    const invitations = await allInvitations();
    expect(invitations[0]?.label).toBe("Núñez, Familia «Los 4» 🎉");
    expect(invitations[0]?.max_seats).toBe(4);
  });

  it("moves an email to its new group when reassigned in the sheet", async () => {
    sheetBody = csv("1,Pareja Uno,shared@example.com,2");
    await runCsvImport(env, "cron");

    // The address moves from group 1 to group 2.
    sheetBody = csv("1,Pareja Uno,,2", "2,Solo,shared@example.com,1");
    await runCsvImport(env, "cron");

    const invitations = await allInvitations();
    const byKey = new Map(invitations.map((i) => [i.source_key, i]));
    expect(await emailsFor(byKey.get("1")!.id)).toEqual([]);
    expect(await emailsFor(byKey.get("2")!.id)).toEqual(["shared@example.com"]);
  });

  it("throws when the sheet cannot be fetched, without writing sync_log", async () => {
    globalThis.fetch = async () => new Response("nope", { status: 500 });
    await expect(runCsvImport(env, "cron")).rejects.toThrow();

    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM sync_log")
      .bind()
      .all<{ n: number }>();
    expect(results?.[0]?.n).toBe(0);
  });
});

describe("/admin/sync endpoint", () => {
  it("lets an admin trigger a sync and redirects back with the outcome", async () => {
    sheetBody = csv("1,Isabel Pazo,isabel@example.com,1");
    const cookie = await loginAs(ADMIN);

    const response = await postForm("/admin/sync", {}, cookie);
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/admin?sync=imported");
    expect(await allInvitations()).toHaveLength(1);

    const log = await lastSyncLog();
    expect(log?.actor).toBe(ADMIN);
  });

  it("forbids guests and anonymous callers", async () => {
    await seedGuest();
    const guestCookie = await loginAs(GUEST);

    const guest = await postForm("/admin/sync", {}, guestCookie);
    expect(guest.status).toBe(403);

    const anonymous = await postForm("/admin/sync", {});
    expect(anonymous.status).toBe(401);
  });
});

describe("panel edits win over sheet sync (PP-58)", () => {
  it("skips edited and removed groups on a changed sheet and on 'Sincronizar ahora', while syncing the rest", async () => {
    sheetBody = csv(
      "1,Ana Original,ana@example.com,2",
      "2,Bea Original,bea@example.com,2",
      "3,Cris Original,cris@example.com,2",
      "5,Normal Original,normal@example.com,2",
    );
    await runCsvImport(env, "cron");
    const initial = (await allInvitations()).map((r) => ({ id: r.id, key: r.source_key }));
    const idByKey = new Map(initial.map((r) => [r.key, r.id]));
    const id1 = idByKey.get("1")!;
    const id2 = idByKey.get("2")!;
    const id3 = idByKey.get("3")!;
    const id5 = idByKey.get("5")!;
    const anaRow = await env.DB.prepare("SELECT id FROM guests WHERE invitation_id = ?1")
      .bind(id1)
      .first<{ id: number }>();
    const cridRow = await env.DB.prepare("SELECT id FROM guests WHERE invitation_id = ?1")
      .bind(id3)
      .first<{ id: number }>();

    const cookie = await loginAs(ADMIN);

    // Edit group 1 via the panel (label, seats, guest rename, extra email).
    const edit1 = await postForm(
      "/admin/invitados",
      {
        action: "save",
        invitation: String(id1),
        label: "Ana Editada Panel",
        maxSeats: "3",
        memberKey: [`id:${anaRow!.id}`, "new:0"],
        memberName: ["Ana Panel", "Nuevo Panel"],
        primaryKey: `id:${anaRow!.id}`,
        emailKey: ["ana@example.com", ""],
        emailValue: ["ana.panel@example.com", "extra.panel@example.com"],
      },
      cookie,
    );
    expect(edit1.status).toBe(303);

    // Also edit group 3 lightly (sets manual_override) and later drop it from the sheet:
    // deactivateMissing must NOT deactivate a manual_override group.
    const edit3 = await postForm(
      "/admin/invitados",
      {
        action: "save",
        invitation: String(id3),
        label: "Cris Panel",
        maxSeats: "2",
        memberKey: [`id:${cridRow!.id}`],
        memberName: ["Cris Original"],
        primaryKey: `id:${cridRow!.id}`,
        emailKey: ["cris@example.com"],
        emailValue: ["cris@example.com"],
      },
      cookie,
    );
    expect(edit3.status).toBe(303);

    // Remove (deactivate) group 2 from the panel.
    const remove2 = await postForm(
      "/admin",
      { action: "confirmar-baja", invitation: String(id2) },
      cookie,
    );
    expect(remove2.status).toBe(303);

    // Sheet changes (different content hash): contradicts groups 1 & 2, drops 3, edits 5, adds 4.
    sheetBody = csv(
      "1,Ana Hoja Cambiada,ana.hoja@example.com,5",
      "2,Bea Hoja Vuelve,bea@example.com,2",
      "4,Nueva Cuatro,cuatro@example.com,2",
      "5,Normal Cambiado En Hoja,normal@example.com,6",
    );
    const sync = await postForm("/admin/sync", {}, cookie);
    expect(sync.status).toBe(303);
    expect(sync.headers.get("Location")).toBe("/admin?sync=imported");

    const rows = await allInvitations();
    const g1 = rows.find((r) => r.id === id1)!;
    expect(g1).toMatchObject({ label: "Ana Editada Panel", max_seats: 3, active: 1 });
    expect(await guestsFor(id1)).toEqual([
      { name: "Ana Panel", is_primary: 1 },
      { name: "Nuevo Panel", is_primary: 0 },
    ]);
    expect(await emailsFor(id1)).toEqual(["ana.panel@example.com", "extra.panel@example.com"]);

    // Removed group 2 is NEVER reactivated by the sheet, and its guests/emails untouched.
    const g2 = rows.find((r) => r.id === id2)!;
    expect(g2).toMatchObject({ label: "Bea Original", active: 0 });
    expect(await guestsFor(id2)).toEqual([{ name: "Bea Original", is_primary: 1 }]);
    expect(await emailsFor(id2)).toEqual(["bea@example.com"]);

    // Edited group 3 is absent from the sheet, yet stays active under panel control.
    const g3 = rows.find((r) => r.id === id3)!;
    expect(g3).toMatchObject({ label: "Cris Panel", active: 1 });

    // Un-edited group 5 still follows the sheet, and new group 4 is imported.
    const g5 = rows.find((r) => r.id === id5)!;
    expect(g5).toMatchObject({ label: "Normal Cambiado En Hoja", max_seats: 6, active: 1 });
    expect(rows.some((r) => r.source_key === "4")).toBe(true);

    // sync_log counts only the groups actually upserted (4 and 5 = 2).
    const log = await lastSyncLog();
    expect(log?.invitations).toBe(2);
  });
});
