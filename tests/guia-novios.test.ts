import { describe, expect, it, inject } from "vitest";

/**
 * PP-20 · the handover guide. It is the couple's only documentation, so the
 * checklist it promises must actually exist and the commands it names must be
 * real scripts in the repository.
 *
 * The guide and the repo layout are read in the Node context
 * (tests/global-setup.ts) and injected here: the test files run inside workerd,
 * which has no filesystem access.
 */
const { guide, packageJson, pageFiles } = inject("repoFiles");

describe("handover guide", () => {
  it("covers every task the couple needs to do alone", () => {
    const topics: [string, string[]][] = [
      ["entrar al panel", ["/login", "ADMIN_EMAILS"]],
      ["ver quién viene", ["Confirmaciones", "Descargar CSV"]],
      [
        "enviar y reenviar invitaciones",
        ["Enviar invitaciones", "Enviar recordatorios", "Reenviar invitaciones"],
      ],
      ["añadir un invitado", ["ID,Invitado,Correo,Plazas", "Plazas"]],
      ["editar o quitar invitados", ["Editar", "Eliminar", "Reactivar", "Ver eliminados"]],
      ["sincronizar la hoja", ["Sincronizar ahora", "desactiva"]],
      ["cambiar una respuesta", ["Responder por un invitado", "15 de mayo de 2027"]],
      ["reenviar un código", ["Enviar código", "Caduca en 10 minutos"]],
      ["invitados sin correo", ["Enlaces de invitación", "Revocar"]],
      ["publicar un cambio", ["pull request", "SinglePage.astro"]],
      ["checklist antes de la boda", ["npm run db:backup", "alergias"]],
      ["si algo falla", ["boda@vichisa.com"]],
    ];

    for (const [topic, needles] of topics) {
      for (const needle of needles) {
        expect(guide, `${topic}: ${needle}`).toContain(needle);
      }
    }
  });

  it("names only npm scripts that exist", () => {
    const pkg = JSON.parse(packageJson) as { scripts: Record<string, string> };
    const commands = [...guide.matchAll(/npm run ([\w:-]+)/g)].map((match) => match[1]);
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      expect(pkg.scripts, `npm run ${command}`).toHaveProperty(command);
    }
  });

  it("names only admin pages that exist", () => {
    const pages = new Set(pageFiles);
    // The guide names the routes as bare paths (`/admin`, `/login`), either in
    // backticks or in a markdown link.
    const backticked = [...guide.matchAll(/`\/(admin[\w/-]*|login)`/g)].map((match) => match[1]);
    const linked = [...guide.matchAll(/\]\(\/(admin[\w/-]*|login)\)/g)].map((match) => match[1]);
    const referenced = [...new Set([...backticked, ...linked])];
    expect(referenced.length).toBeGreaterThan(0);
    for (const path of referenced) {
      const candidates = [path, `${path}/index`];
      expect(
        candidates.some((candidate) => pages.has(candidate)),
        `admin page ${path}`,
      ).toBe(true);
    }
  });

  it("does not leak secrets or fixture addresses", () => {
    expect(guide).not.toContain("SESSION_SECRET");
    expect(guide).not.toContain("TURNSTILE_SECRET");
    expect(guide).not.toContain("RESEND_API_KEY");
    expect(guide).not.toContain("SHEET_CSV_URL");
    expect(guide).not.toContain("ana@example.com");
    expect(guide).not.toContain("admin1@example.com");
    expect(guide).not.toContain("re_");
  });

  it("is written in Spanish for the couple", () => {
    expect(guide).toContain("# Guía para Isabel y Vicente");
    expect(guide).toMatch(/les llega|llevan al catering|les cuadra|necesitan/i);
    expect(guide).not.toMatch(/\bthe couple\b|\byou\b/i);
  });

  it("uses neutral Spanish, not peninsular vosotros forms", () => {
    // The guide addresses the couple, so it must not slip back into vosotros.
    // Whole words only: "marcadas" (the marked rows) is not the imperative.
    for (const form of [
      "Podéis",
      "podéis",
      "necesitáis",
      "queráis",
      "pulsad",
      "marcad",
      "mirad",
      "pedid",
      "elegid",
      "escribid",
      "escribidnos",
      "habéis",
      "vuestro",
      "vosotros",
      "tenéis",
      "usasteis",
      "creasteis",
      "editasteis",
      "quitasteis",
    ]) {
      expect(guide, form).not.toMatch(new RegExp(`\\b${form}\\b`));
    }
  });
});
