import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { inflateRawSync } from "node:zlib";
import { describe, it } from "node:test";
import {
  backupDownloadFilename,
  canDownloadOrgBackup,
  csvEscape,
  omitSecretFields,
  rowsToCsv,
  streamOrgBackupZip,
  writeOrgBackupFiles,
  type BackupDb,
} from "./org-backup";
import { ZipWriter, dosDateTime } from "./zip-writer";

describe("canDownloadOrgBackup", () => {
  it("allows supervisors and a CREATOR platform-owner role", () => {
    assert.equal(canDownloadOrgBackup("SUPERVISOR"), true);
    assert.equal(canDownloadOrgBackup("CREATOR"), true);
  });

  it("rejects technicians, customers, and missing roles", () => {
    assert.equal(canDownloadOrgBackup("TECH"), false);
    assert.equal(canDownloadOrgBackup("CUSTOMER"), false);
    assert.equal(canDownloadOrgBackup(undefined), false);
    assert.equal(canDownloadOrgBackup(null), false);
    assert.equal(canDownloadOrgBackup(""), false);
  });
});

describe("omitSecretFields", () => {
  it("strips password hashes and other secret keys, including nested ones", () => {
    const cleaned = omitSecretFields({
      id: "u1",
      username: "tw",
      passwordHash: "SHOULD_NOT_APPEAR",
      password: "nope",
      apiKey: "nope",
      printPrefs: { theme: "light", token: "nope" },
    });
    assert.deepEqual(cleaned, {
      id: "u1",
      username: "tw",
      printPrefs: { theme: "light" },
    });
    assert.equal(JSON.stringify(cleaned).includes("SHOULD_NOT_APPEAR"), false);
    assert.equal(JSON.stringify(cleaned).includes("password"), false);
  });
});

describe("CSV helpers", () => {
  it("escapes quotes, commas, and newlines", () => {
    assert.equal(csvEscape(null), "");
    assert.equal(csvEscape(undefined), "");
    assert.equal(csvEscape("plain"), "plain");
    assert.equal(csvEscape("a,b"), '"a,b"');
    assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
    assert.equal(csvEscape("line\nbreak"), '"line\nbreak"');
    assert.equal(
      csvEscape(new Date("2026-12-04T03:00:00.000Z")),
      "2026-12-04T03:00:00.000Z"
    );
  });

  it("builds a csv with a header and one row per record", () => {
    const csv = rowsToCsv([
      { id: "1", name: "Alpha, Inc", notes: null },
      { id: "2", name: "Beta", notes: "ok" },
    ]);
    assert.equal(csv, 'id,name,notes\n1,"Alpha, Inc",\n2,Beta,ok\n');
  });
});

describe("backupDownloadFilename", () => {
  it("uses the org slug and a UTC timestamp", () => {
    const name = backupDownloadFilename(
      "MEUT Demo!",
      new Date("2026-12-04T03:41:00.000Z")
    );
    assert.equal(name, "meut-backup-meut-demo-2026-12-04T03-41-00-000Z.zip");
  });
});

describe("ZipWriter", () => {
  it("writes a deflate zip that unzip can read", async () => {
    const chunks: Buffer[] = [];
    const out = new PassThrough();
    out.on("data", (c: Buffer) => chunks.push(c));
    const zip = new ZipWriter(out, new Date("2026-12-04T03:41:00.000Z"));
    await zip.addBuffer("hello.txt", "hello backup\n");
    await zip.finalize();
    const archive = Buffer.concat(chunks);
    const files = unzipAll(archive);
    assert.equal(files["hello.txt"].toString("utf8"), "hello backup\n");
    const { time, date } = dosDateTime(new Date("2026-12-04T03:41:00.000Z"));
    assert.equal(typeof time, "number");
    assert.equal(typeof date, "number");
  });

  it("adds a file from disk", async () => {
    const dir = await mkdtemp(join(tmpdir(), "meut-zip-test-"));
    try {
      const src = join(dir, "data.json");
      await writeFile(src, '{"ok":true}\n');
      const chunks: Buffer[] = [];
      const out = new PassThrough();
      out.on("data", (c: Buffer) => chunks.push(c));
      const zip = new ZipWriter(out);
      await zip.addFile("data.json", src);
      await zip.finalize();
      const files = unzipAll(Buffer.concat(chunks));
      assert.equal(files["data.json"].toString("utf8"), '{"ok":true}\n');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("writeOrgBackupFiles", () => {
  it("exports only the session organization and omits password hashes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "meut-ob-"));
    try {
      const db = makeFakeDb();
      const manifest = await writeOrgBackupFiles({
        db,
        organizationId: "org-1",
        exportedBy: {
          userId: "u-sup",
          username: "tw",
          role: "SUPERVISOR",
        },
        dir,
        now: new Date("2026-12-04T03:41:00.000Z"),
      });

      assert.equal(manifest.organizationId, "org-1");
      assert.equal(manifest.tables.users, 2);
      assert.equal(manifest.tables.equipment, 1);
      assert.equal(manifest.tables["work-orders"], 1);
      assert.equal(manifest.tables.facilities, 1);
      assert.equal(manifest.tables.counters, 1);
      assert.equal(manifest.tables["pm-procedure-steps"], 1);

      const users = JSON.parse(
        await readFile(join(dir, "users.json"), "utf8")
      ) as Record<string, unknown>[];
      assert.equal(users.length, 2);
      assert.deepEqual(
        users.map((u) => u.username).sort(),
        ["tech", "tw"]
      );
      for (const user of users) {
        assert.equal("passwordHash" in user, false);
      }
      const usersCsv = await readFile(join(dir, "users.csv"), "utf8");
      assert.equal(usersCsv.includes("password"), false);
      assert.equal(usersCsv.includes("$2a$"), false);

      const otherOrgLeak = JSON.stringify({
        users,
        equipment: await readFile(join(dir, "equipment.json"), "utf8"),
        workOrders: await readFile(join(dir, "work-orders.json"), "utf8"),
      });
      assert.equal(otherOrgLeak.includes("org-2"), false);
      assert.equal(otherOrgLeak.includes("secret-hash"), false);

      const logo = await readFile(join(dir, "logo.png"));
      assert.equal(logo.equals(Buffer.from("png-bytes")), true);

      const orgJson = JSON.parse(
        await readFile(join(dir, "organization.json"), "utf8")
      ) as Record<string, unknown>[];
      assert.equal(orgJson[0]?.logoFile, "logo.png");
      assert.equal(orgJson[0]?.logoDataUrl, "(omitted; see logo file)");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("refuses to export an organization that is not the session org", async () => {
    const dir = await mkdtemp(join(tmpdir(), "meut-ob-miss-"));
    try {
      await assert.rejects(
        () =>
          writeOrgBackupFiles({
            db: makeFakeDb(),
            organizationId: "org-missing",
            exportedBy: { userId: "u-sup", role: "SUPERVISOR" },
            dir,
          }),
        /Organization not found/
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("streamOrgBackupZip", () => {
  it("returns a zip with a manifest of row counts", async () => {
    const chunks: Buffer[] = [];
    const out = new PassThrough();
    out.on("data", (c: Buffer) => chunks.push(c));
    const manifest = await streamOrgBackupZip({
      db: makeFakeDb(),
      organizationId: "org-1",
      exportedBy: { userId: "u-sup", username: "tw", role: "SUPERVISOR" },
      out,
      now: new Date("2026-12-04T03:41:00.000Z"),
    });
    const files = unzipAll(Buffer.concat(chunks));
    assert.ok(files["manifest.json"]);
    const fromZip = JSON.parse(files["manifest.json"].toString("utf8")) as {
      tables: Record<string, number>;
    };
    assert.deepEqual(fromZip.tables, manifest.tables);
    assert.equal(manifest.tables.equipment, 1);
    assert.ok(files["users.csv"].toString("utf8").startsWith("id,"));
    assert.equal(files["users.json"].toString("utf8").includes("password"), false);
  });
});

function paginate<T extends { id: string }>(
  rows: T[],
  args: {
    take: number;
    skip?: number;
    cursor?: { id: string };
  }
): T[] {
  let start = 0;
  if (args.cursor) {
    const idx = rows.findIndex((row) => row.id === args.cursor?.id);
    start = idx >= 0 ? idx + (args.skip ?? 0) : rows.length;
  }
  return rows.slice(start, start + args.take);
}

function makeFakeDb(): BackupDb {
  const logoDataUrl =
    "data:image/png;base64," + Buffer.from("png-bytes").toString("base64");
  const orgs = [
    {
      id: "org-1",
      name: "MEUT Demo",
      slug: "meut-demo",
      tier: "CREATOR",
      active: true,
      stripeCustomerId: "cus_x",
      stripeSubscriptionId: null,
      billingInterval: null,
      extraSeats: 0,
      lastImportAt: null,
      lastImportSummary: null,
      logoDataUrl,
      logoUpdatedAt: new Date("2026-01-01T00:00:00.000Z"),
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: "org-2",
      name: "Other Org",
      slug: "other",
      tier: "STARTER",
      active: true,
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      billingInterval: null,
      extraSeats: 0,
      lastImportAt: null,
      lastImportSummary: null,
      logoDataUrl: null,
      logoUpdatedAt: null,
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ];
  const users = [
    {
      id: "u-sup",
      organizationId: "org-1",
      techId: "TW",
      username: "tw",
      name: "Travis",
      firstName: "Travis",
      lastName: "Woods",
      passwordHash: "secret-hash",
      role: "SUPERVISOR",
      hospitalId: null,
      initials: "TW",
      securityLevel: 9,
      active: true,
      canAddPortalUsers: false,
      printPrefs: { cols: ["controlNum"] },
      phone: null,
      email: "travis@meut.app",
      jobTitle: "Owner",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: "u-tech",
      organizationId: "org-1",
      techId: "T2",
      username: "tech",
      name: "Tech",
      firstName: "A",
      lastName: "Tech",
      passwordHash: "secret-hash",
      role: "TECH",
      hospitalId: null,
      initials: "AT",
      securityLevel: 1,
      active: true,
      canAddPortalUsers: false,
      printPrefs: null,
      phone: null,
      email: null,
      jobTitle: null,
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: "u-other",
      organizationId: "org-2",
      techId: "XX",
      username: "other",
      name: "Other",
      firstName: null,
      lastName: null,
      passwordHash: "secret-hash",
      role: "SUPERVISOR",
      hospitalId: null,
      initials: null,
      securityLevel: null,
      active: true,
      canAddPortalUsers: false,
      printPrefs: null,
      phone: null,
      email: null,
      jobTitle: null,
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ];
  const hospitals = [
    {
      id: "h-1",
      organizationId: "org-1",
      hospId: "H1",
      name: "Main",
      address: null,
      city: null,
      state: null,
      zip: null,
      phone: null,
      contact: null,
      beds: null,
      active: true,
      comments: null,
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ];
  const equipment = [
    {
      id: "e-1",
      organizationId: "org-1",
      controlNum: "1001",
      hospId: "H1",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: "e-2",
      organizationId: "org-2",
      controlNum: "9999",
      hospId: "XX",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ];
  const workOrders = [
    {
      id: "wo-1",
      organizationId: "org-1",
      woNumber: 1,
      type: "CM",
      status: "OPEN",
      equipmentId: "e-1",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: "wo-2",
      organizationId: "org-2",
      woNumber: 1,
      type: "CM",
      status: "OPEN",
      equipmentId: "e-2",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ];
  const templates = [
    {
      id: "pt-1",
      organizationId: "org-1",
      name: "G8",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: "pt-2",
      organizationId: "org-2",
      name: "Other",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ];
  const steps = [
    { id: "s-1", templateId: "pt-1", sortOrder: 1, text: "Check" },
    { id: "s-2", templateId: "pt-2", sortOrder: 1, text: "Secret step" },
  ];

  const scopedFind =
    <T extends { id: string; organizationId?: string }>(
      rows: T[],
      relation?: (row: T) => boolean
    ) =>
    async (args: {
      where?: unknown;
      take: number;
      skip?: number;
      cursor?: { id: string };
      select?: unknown;
    }) => {
      const where = (args.where ?? {}) as {
        organizationId?: string;
        template?: { organizationId?: string };
      };
      let filtered = rows;
      if (where.organizationId) {
        filtered = filtered.filter(
          (row) => row.organizationId === where.organizationId
        );
      }
      if (where.template?.organizationId) {
        const orgId = where.template.organizationId;
        filtered = filtered.filter((row) =>
          relation ? relation(row) && true : false
        );
        // relation is applied below when provided as org match
        void orgId;
      }
      if (relation && where.template) {
        filtered = rows.filter(relation);
      }
      const page = paginate(filtered, args);
      if (args.select && typeof args.select === "object") {
        const sel = args.select as Record<string, boolean>;
        return page.map((row) => {
          const out: Record<string, unknown> = {};
          for (const key of Object.keys(sel)) {
            if (sel[key]) out[key] = (row as Record<string, unknown>)[key];
          }
          return out as T;
        });
      }
      return page;
    };

  return {
    organization: {
      findFirst: async ({ where }: { where: { id: string } }) =>
        orgs.find((o) => o.id === where.id) ?? null,
    },
    user: { findMany: scopedFind(users) },
    hospital: { findMany: scopedFind(hospitals) },
    department: { findMany: scopedFind([]) },
    equipment: { findMany: scopedFind(equipment) },
    manufacturer: { findMany: scopedFind([]) },
    vendor: { findMany: scopedFind([]) },
    serviceContract: { findMany: scopedFind([]) },
    workOrder: { findMany: scopedFind(workOrders) },
    workOrderEvent: { findMany: scopedFind([]) },
    pmProcedureTemplate: { findMany: scopedFind(templates) },
    pmProcedureStep: {
      findMany: scopedFind(steps, (row) => {
        const tmpl = templates.find((t) => t.id === (row as { templateId: string }).templateId);
        return tmpl?.organizationId === "org-1";
      }),
    },
    pmProcedureSeedDismissal: { findMany: scopedFind([]) },
    userFacility: { findMany: scopedFind([]) },
    counter: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === "wo:org-1" ? { id: "wo:org-1", value: 12 } : null,
    },
  } as unknown as BackupDb;
}

/** Minimal ZIP32 reader for deflated entries produced by ZipWriter. */
function unzipAll(archive: Buffer): Record<string, Buffer> {
  const files: Record<string, Buffer> = {};
  let offset = 0;
  while (offset + 4 <= archive.length) {
    const sig = archive.readUInt32LE(offset);
    if (sig === 0x02014b50 || sig === 0x06054b50) break;
    if (sig !== 0x04034b50) {
      throw new Error(`Unexpected ZIP signature at ${offset}: ${sig.toString(16)}`);
    }
    const method = archive.readUInt16LE(offset + 8);
    const nameLen = archive.readUInt16LE(offset + 26);
    const extraLen = archive.readUInt16LE(offset + 28);
    const name = archive.toString("utf8", offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    const compressedSize = archive.readUInt32LE(offset + 18);
    const compressed = archive.subarray(dataStart, dataStart + compressedSize);
    if (method !== 8) throw new Error(`Unsupported method ${method} for ${name}`);
    files[name] = inflateRawSync(compressed);
    offset = dataStart + compressedSize;
  }
  return files;
}
