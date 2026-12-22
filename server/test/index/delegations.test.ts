import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { DelegationRegisterSchema } from "@brain/shared";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { loadConfig } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { createApp } from "../../src/http/app.ts";
import { splitTableRow } from "../../src/index/delegations.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { localSyncStatus } from "../../src/sync/status.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

let root: string;
let cleanup: () => Promise<void>;
let index: VaultIndex;
let app: ReturnType<typeof createApp>;

const REGISTER_PATH = "work/org-ops/delegations.md";

beforeEach(async () => {
  ({ root, cleanup } = await copyExampleVault());
  index = await VaultIndex.open(root, {
    timezone: "UTC",
    now: () => new Date("2026-10-20T12:00:00Z"),
    checkRunner: { run: async () => [] },
  });
  app = createApp({
    config: loadConfig({ VAULT_PATH: root, TZ: "UTC" }),
    index,
    hub: new EventHub(),
    sync: localSyncStatus(false),
    readLog,
  });
});

afterEach(async () => {
  index.close();
  await cleanup();
});

async function writeRegister(content: string, path = REGISTER_PATH) {
  const full = join(root, path);
  await mkdir(join(full, ".."), { recursive: true });
  await writeFile(full, content, "utf8");
  await index.reload([path]);
}

describe("delegations register", () => {
  it("keeps pipes inside wikilinks and escaped pipes when splitting table rows", () => {
    const cells = splitTableRow(
      "| del-1 | eventi | Titolo A \\| B | [[marta-quiroga|Marta]] | [[jonas-weber]] | planned | 2026-10-25 | Nota | | |",
    );

    expect(cells).toEqual([
      "del-1",
      "eventi",
      "Titolo A | B",
      "[[marta-quiroga|Marta]]",
      "[[jonas-weber]]",
      "planned",
      "2026-10-25",
      "Nota",
      "",
      "",
    ]);
  });

  it("returns found: false when the vault has no delegations register", async () => {
    const response = await app.request("/api/delegations");
    expect(response.status).toBe(200);
    const data = DelegationRegisterSchema.parse(await response.json());
    expect(data).toEqual({ found: false, sources: [], items: [], warnings: [] });
  });

  it("parses multiple teams, resolves existing contacts without creating cards, and handles self", async () => {
    const contactsBefore = index.items("contacts", { includePrivate: true })?.length ?? 0;

    await writeRegister(`# Delegation register

## Delegations

| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ev-venue | eventi | Prenotazione aula evento | [[marta-quiroga]] | [[tomas-ekberg]], [[lena-okafor]] | planned | 2026-10-15 | Confermare con [[sam-oduya]] | Prima bozza ricevuta | https://example.org/venue |
| it-dns | it | Rinnovo record DNS | self | [[tomas-ekberg]] | in_progress | 2026-10-23 | Verificare TTL | | [Runbook](https://example.org/dns) |
| des-kit | design | Template locandina | [[priya-natarajan|Priya]] | | done | 2026-10-05 | | Kit pubblicato | [[garden-plan]] |
| soc-plan | social | Piano editoriale autunno | [[lena-okafor]] | [[marta-quiroga]] | waiting | | Attendere ok calendario | | javascript:alert(1) |
`);

    const response = await app.request("/api/delegations");
    expect(response.status).toBe(200);
    const register = DelegationRegisterSchema.parse(await response.json());

    expect(register.found).toBe(true);
    expect(register.sources).toEqual([REGISTER_PATH]);
    expect(register.warnings).toEqual([]);
    expect(register.items).toHaveLength(4);

    // No person cards are created in the vault.
    expect(index.items("contacts", { includePrivate: true })?.length ?? 0).toBe(contactsBefore);

    const venue = register.items.find((entry) => entry.id === "ev-venue");
    expect(venue).toMatchObject({
      team: "eventi",
      status: "planned", // Past due date does not alter status; interim result does not close it.
      due: "2026-10-15",
      result: "Prima bozza ricevuta",
      lead: {
        kind: "person",
        path: "contacts/marta-quiroga.md",
        label: "Marta Quiroga",
        resolved: true,
      },
      resultLink: { kind: "url", url: "https://example.org/venue" },
    });
    expect(venue?.contributors.map((c) => (c.kind === "person" ? c.path : null))).toEqual([
      "contacts/tomas-ekberg.md",
      "contacts/lena-okafor.md",
    ]);
    expect(venue?.links).toEqual([
      { target: "sam-oduya", path: "contacts/sam-oduya.md", title: "Sam oduya" },
    ]);

    const dns = register.items.find((entry) => entry.id === "it-dns");
    expect(dns?.lead).toEqual({ kind: "self", raw: "self" });
    expect(dns?.resultLink).toEqual({
      kind: "url",
      raw: "[Runbook](https://example.org/dns)",
      url: "https://example.org/dns",
      label: "Runbook",
    });

    const kit = register.items.find((entry) => entry.id === "des-kit");
    expect(kit?.resultLink).toEqual({
      kind: "item",
      raw: "[[garden-plan]]",
      target: "garden-plan",
      path: "notes/garden-plan.md",
      label: "Garden plan",
      resolved: true,
    });

    // Unsafe javascript: links are downgraded to harmless text.
    const soc = register.items.find((entry) => entry.id === "soc-plan");
    expect(soc?.resultLink).toEqual({
      kind: "text",
      raw: "javascript:alert(1)",
      label: "javascript:alert(1)",
    });
  });

  it("isolates malformed rows and unresolved references without blocking valid delegations", async () => {
    await writeRegister(`# Register

| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ok-1 | eventi | Incarico valido | [[marta-quiroga]] | [[missing-person]] | in_progress | 2026-10-28 | Avanti | | |
| bad-status | it | Stato invalido | [[jonas-weber]] | | unknown_state | 2026-10-29 | | | |
| truncated | design | Riga rotta | [[lena-okafor]] |
| ok-1 | eventi | Duplicato | [[marta-quiroga]] | | planned | | | | |
| bad-due | social | Data non valida | [[ghost-lead]] | | waiting | 2026-02-30 | Check | | |
`);

    const register = index.delegations({ includePrivate: false });
    expect(register.found).toBe(true);
    expect(register.items.map((entry) => entry.id)).toEqual(["ok-1", "bad-due"]);

    const ok1 = register.items.find((entry) => entry.id === "ok-1");
    expect(ok1?.contributors).toEqual([
      {
        kind: "person",
        raw: "[[missing-person]]",
        target: "missing-person",
        slug: "missing-person",
        label: "Missing Person",
        path: null,
        resolved: false,
      },
    ]);

    const badDue = register.items.find((entry) => entry.id === "bad-due");
    expect(badDue?.due).toBeNull();
    expect(badDue?.lead).toMatchObject({ kind: "person", resolved: false, path: null });

    const codes = register.warnings.map((warning) => warning.code);
    expect(codes).toContain("unresolved-person");
    expect(codes).toContain("invalid-status");
    expect(codes).toContain("malformed-row");
    expect(codes).toContain("duplicate-id");
    expect(codes).toContain("invalid-due");
  });

  it("updates immediately after a vault refresh without manual import", async () => {
    await writeRegister(`| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ev-1 | eventi | Raccolta sponsor | [[marta-quiroga]] | [[jonas-weber]] | in_progress | 2026-10-24 | Inviare deck | | |
`);

    expect(index.delegations({ includePrivate: false }).items[0]?.result).toBeNull();

    await writeRegister(`| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ev-1 | eventi | Raccolta sponsor | [[marta-quiroga]] | [[jonas-weber]] | in_progress | 2026-10-24 | Confermare logo | Due sponsor confermati | https://example.org/sponsors |
`);

    const updated = DelegationRegisterSchema.parse(
      await (await app.request("/api/delegations")).json(),
    );

    expect(updated.items[0]).toMatchObject({
      id: "ev-1",
      status: "in_progress",
      result: "Due sponsor confermati",
      resultLink: { kind: "url", url: "https://example.org/sponsors" },
    });
  });

  it("respects private frontmatter on the register and private person cards", async () => {
    await writeRegister(`---
private: true
---
# Private register

| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| priv-1 | eventi | Piano riservato | [[marta-quiroga]] | | planned | 2026-10-25 | Step segreto | | |
`);

    const publicRes = await app.request("/api/delegations");
    const publicText = await publicRes.text();
    expect(publicRes.status).toBe(200);
    expect(publicText).not.toContain("priv-1");
    expect(publicText).not.toContain("Piano riservato");
    expect(publicText).not.toContain(REGISTER_PATH);
    expect(DelegationRegisterSchema.parse(JSON.parse(publicText)).found).toBe(false);

    const privateRes = await app.request("/api/delegations?private=1");
    expect(privateRes.status).toBe(200);
    const privateData = DelegationRegisterSchema.parse(await privateRes.json());
    expect(privateData.found).toBe(true);
    expect(privateData.items.map((entry) => entry.id)).toEqual(["priv-1"]);

    // A public register referencing a private contact (jonas-weber) never leaks it publicly.
    await writeRegister(`| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| pub-1 | eventi | Incontro pubblico | [[marta-quiroga]] | [[jonas-weber]] | planned | 2026-10-25 | | | |
`);

    const publicRefRes = await app.request("/api/delegations");
    const publicRefText = await publicRefRes.text();
    expect(publicRefText).not.toContain("jonas-weber");
    expect(publicRefText).not.toContain("Jonas Weber");

    const privateRefData = DelegationRegisterSchema.parse(
      await (await app.request("/api/delegations?private=1")).json(),
    );

    expect(privateRefData.items[0]?.contributors[0]).toMatchObject({
      kind: "person",
      path: "contacts/jonas-weber.md",
      label: "Jonas Weber",
      resolved: true,
    });
  });

  it("parses optional Assigned by across legacy 10-column and extended 11-column tables without attributing unknown origins", async () => {
    const contactsBefore = index.items("contacts", { includePrivate: true })?.length ?? 0;

    await writeRegister(`# Mixed register

## Legacy 10-column table (no Assigned by column)

| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| leg-ev | eventi | Vecchio incarico senza campo | [[marta-quiroga]] | [[tomas-ekberg]] | planned | 2026-10-24 | Verificare sala | | |

## Extended 11-column table

| ID | Team | Title | Lead | Contributors | Assigned by | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| des-assign | design | Locandina autunno | [[tomas-ekberg]] | [[lena-okafor]] | [[priya-natarajan]] | in_progress | 2026-10-22 | Mandare bozza | | |
| it-auto | it | Audit server | [[marta-quiroga]] | | [[marta-quiroga]] | in_progress | 2026-10-25 | Controllare backup | | |
| it-self-assign | it | Rinnovo dominio | [[lena-okafor]] | | self | planned | 2026-10-28 | Confermare registrar | | |
| adm-blank | amministrativo | Revisione verbale | [[marta-quiroga]] | [[tomas-ekberg]] | | planned | 2026-11-01 | Rileggere bozza | | |
| bad-assigner | social | Doppio assegnatore | [[lena-okafor]] | | [[priya-natarajan]], [[marta-quiroga]] | waiting | | | | |
| ghost-assigner | it | Assegnatore non risolto | [[tomas-ekberg]] | | [[missing-lead]] | planned | | | | |
`);

    const register = DelegationRegisterSchema.parse(
      await (await app.request("/api/delegations")).json(),
    );

    expect(register.found).toBe(true);
    expect(register.items).toHaveLength(7);
    expect(index.items("contacts", { includePrivate: true })?.length ?? 0).toBe(contactsBefore);

    // Legacy 10-column row stays compatible with assignedBy: null (never attributed to self).
    const legacy = register.items.find((entry) => entry.id === "leg-ev");
    expect(legacy?.assignedBy).toBeNull();

    // Assigned by another existing person (distinct from lead and contributors).
    const assigned = register.items.find((entry) => entry.id === "des-assign");
    expect(assigned?.assignedBy).toEqual({
      kind: "person",
      raw: "[[priya-natarajan]]",
      target: "priya-natarajan",
      slug: "priya-natarajan",
      label: "Priya Natarajan",
      path: "contacts/priya-natarajan.md",
      resolved: true,
    });

    // Taken on autonomously: assignedBy matches lead.
    const autonomous = register.items.find((entry) => entry.id === "it-auto");
    expect(autonomous?.assignedBy).toEqual(autonomous?.lead);

    // Assigned by self to another person.
    const selfAssignedOther = register.items.find((entry) => entry.id === "it-self-assign");
    expect(selfAssignedOther?.assignedBy).toEqual({ kind: "self", raw: "self" });

    // Cross-cutting transversal team with empty Assigned by cell stays null.
    const adminBlank = register.items.find((entry) => entry.id === "adm-blank");
    expect(adminBlank?.team).toBe("amministrativo");
    expect(adminBlank?.assignedBy).toBeNull();

    // Multiple links in Assigned by emit a non-blocking warning and leave assignedBy null.
    const badAssigner = register.items.find((entry) => entry.id === "bad-assigner");
    expect(badAssigner?.assignedBy).toBeNull();
    expect(
      register.warnings.some((w) => w.code === "invalid-assigned-by" && w.rowId === "bad-assigner"),
    ).toBe(true);

    // Unresolved assigner emits warning without creating a card.
    const ghostAssigner = register.items.find((entry) => entry.id === "ghost-assigner");
    expect(ghostAssigner?.assignedBy).toBeNull();
    expect(
      register.warnings.some((w) => w.code === "unresolved-person" && w.rowId === "ghost-assigner"),
    ).toBe(true);
  });

  it("accepts unchanged rows when Assegnato da is appended to the same table", async () => {
    await writeRegister(`
| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link | Assegnato da |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| old | eventi | Sala | [[marta-quiroga]] | | planned | 2026-10-24 | Verifica | | https://example.org/ |
| new | it | Server | [[tomas-ekberg]] | [[marta-quiroga]] | in_progress | | | | | [[tomas-ekberg]] |
| amb | design | Poster | self | | planned | | | | | self, [[marta-quiroga]] |
| short | social | Post | self | | planned | | | |
`);

    const register = DelegationRegisterSchema.parse(
      await (await app.request("/api/delegations")).json(),
    );

    expect(register.items).toMatchObject([
      {
        id: "old",
        assignedBy: null,
        due: "2026-10-24",
        resultLink: { url: "https://example.org/" },
      },
      { id: "new", assignedBy: { slug: "tomas-ekberg" } },
      { id: "amb", assignedBy: null },
    ]);
    expect(register.warnings).toMatchObject([
      { rowId: "amb", code: "invalid-assigned-by" },
      { rowId: "short", code: "malformed-row" },
    ]);
  });

  it("supports Italian header alias Assegnato da and redacts private assigners publicly", async () => {
    await writeRegister(`| ID | Team | Title | Lead | Contributors | Assegnato da | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| priv-assign | design | Grafica riservata | [[marta-quiroga]] | | [[jonas-weber]] | in_progress | 2026-10-25 | | | |
`);

    const publicRes = await app.request("/api/delegations");
    const publicText = await publicRes.text();
    expect(publicText).not.toContain("jonas-weber");
    expect(publicText).not.toContain("Jonas Weber");
    const publicData = DelegationRegisterSchema.parse(JSON.parse(publicText));
    expect(publicData.items[0]?.assignedBy).toBeNull();

    const privateData = DelegationRegisterSchema.parse(
      await (await app.request("/api/delegations?private=1")).json(),
    );

    expect(privateData.items[0]?.assignedBy).toMatchObject({
      kind: "person",
      path: "contacts/jonas-weber.md",
      label: "Jonas Weber",
      resolved: true,
    });
  });
});
