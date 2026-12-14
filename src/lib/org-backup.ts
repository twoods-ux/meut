import { createWriteStream } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import type { Prisma } from "@prisma/client";
import { ZipWriter } from "./zip-writer";

/** Rows fetched per query so large orgs (tens of thousands of work orders) stay bounded. */
export const ORG_BACKUP_BATCH = 1000;

export const SECRET_FIELD_NAMES = [
  "passwordHash",
  "password",
  "password_hash",
  "secret",
  "token",
  "accessToken",
  "refreshToken",
  "apiKey",
  "api_key",
] as const;

const SECRET_FIELD_SET = new Set<string>(SECRET_FIELD_NAMES);

/** Explicit user columns so passwordHash can never sneak into a select *. */
export const USER_BACKUP_SELECT = {
  id: true,
  organizationId: true,
  techId: true,
  username: true,
  name: true,
  firstName: true,
  lastName: true,
  role: true,
  hospitalId: true,
  initials: true,
  securityLevel: true,
  active: true,
  canAddPortalUsers: true,
  printPrefs: true,
  phone: true,
  email: true,
  jobTitle: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export type BackupActor = {
  userId: string;
  username?: string | null;
  role: string;
};

export type OrgBackupManifest = {
  formatVersion: 1;
  exportedAt: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  exportedBy: BackupActor;
  tables: Record<string, number>;
  files: string[];
  excludedFields: string[];
  notes: string[];
};

type CursorFindMany<T> = (args: {
  where?: unknown;
  take: number;
  skip?: number;
  cursor?: { id: string };
  orderBy: { id: "asc" };
  select?: unknown;
}) => Promise<T[]>;

type FindManyFn = CursorFindMany<Record<string, unknown>>;

/** Prisma models touched by an organization backup. Loose enough for tests. */
export type BackupDb = {
  organization: {
    findFirst: (args: { where: { id: string } }) => Promise<{
      id: string;
      name: string;
      slug: string;
      logoDataUrl?: string | null;
      [key: string]: unknown;
    } | null>;
  };
  user: { findMany: FindManyFn };
  hospital: { findMany: FindManyFn };
  department: { findMany: FindManyFn };
  equipment: { findMany: FindManyFn };
  manufacturer: { findMany: FindManyFn };
  vendor: { findMany: FindManyFn };
  serviceContract: { findMany: FindManyFn };
  workOrder: { findMany: FindManyFn };
  workOrderEvent: { findMany: FindManyFn };
  pmProcedureTemplate: { findMany: FindManyFn };
  pmProcedureStep: { findMany: FindManyFn };
  pmProcedureSeedDismissal: { findMany: FindManyFn };
  userFacility: { findMany: FindManyFn };
  counter: {
    findUnique: (args: { where: { id: string } }) => Promise<{
      id: string;
      value: number;
    } | null>;
  };
};

/**
 * Supervisors of the current org, plus a CREATOR role if one is ever issued
 * to the platform owner.
 */
export function canDownloadOrgBackup(role?: string | null): boolean {
  return role === "SUPERVISOR" || role === "CREATOR";
}

export function backupDownloadFilename(slug: string, at: Date): string {
  const safe =
    (slug || "org")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "org";
  const stamp = at.toISOString().replace(/[:.]/g, "-").replace(/Z$/, "Z");
  return `meut-backup-${safe}-${stamp}.zip`;
}

/** Strip known secret keys from a record (and nested plain objects). */
export function omitSecretFields<T>(value: T): T {
  return omitSecretsDeep(value) as T;
}

function omitSecretsDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(omitSecretsDeep);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    if (Buffer.isBuffer(value)) return value;
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELD_SET.has(key)) continue;
      out[key] = omitSecretsDeep(v);
    }
    return out;
  }
  return value;
}

export function csvEscape(value: unknown): string {
  if (value == null) return "";
  let text: string;
  if (value instanceof Date) {
    text = value.toISOString();
  } else if (typeof value === "object") {
    text = JSON.stringify(value);
  } else {
    text = String(value);
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function rowsToCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const columns = collectColumns(rows);
  const lines = [columns.map(csvEscape).join(",")];
  for (const row of rows) {
    lines.push(columns.map((col) => csvEscape(row[col])).join(","));
  }
  return lines.join("\n") + "\n";
}

export function collectColumns(rows: Record<string, unknown>[]): string[] {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  return columns;
}

export async function streamOrgBackupZip(opts: {
  db: BackupDb;
  organizationId: string;
  exportedBy: BackupActor;
  out: Writable;
  now?: Date;
}): Promise<OrgBackupManifest> {
  const now = opts.now ?? new Date();
  const stage = await mkdtemp(join(tmpdir(), "meut-org-backup-"));
  try {
    const manifest = await writeOrgBackupFiles({
      db: opts.db,
      organizationId: opts.organizationId,
      exportedBy: opts.exportedBy,
      dir: stage,
      now,
    });
    const zip = new ZipWriter(opts.out, now);
    const files = [...manifest.files].sort();
    for (const name of files) {
      await zip.addFile(name, join(stage, name));
    }
    await zip.finalize();
    return manifest;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function writeOrgBackupFiles(opts: {
  db: BackupDb;
  organizationId: string;
  exportedBy: BackupActor;
  dir: string;
  now?: Date;
}): Promise<OrgBackupManifest> {
  const now = opts.now ?? new Date();
  const { db, organizationId, dir } = opts;

  const org = await db.organization.findFirst({
    where: { id: organizationId },
  });
  if (!org) {
    throw new Error("Organization not found");
  }

  const tables: Record<string, number> = {};
  const files: string[] = [];
  const notes: string[] = [];

  const orgRecord = omitSecretFields(
    toPlain({
      ...org,
      logoDataUrl: org.logoDataUrl ? "(omitted; see logo file)" : null,
    } as Record<string, unknown>)
  );
  const logo = extractLogo(org.logoDataUrl);
  if (logo) {
    const logoName = `logo.${logo.ext}`;
    await writeFile(join(dir, logoName), logo.bytes);
    files.push(logoName);
    orgRecord.logoFile = logoName;
    notes.push(`Organization logo saved as ${logoName}.`);
  }

  await writeTableFiles(dir, "organization", [orgRecord], tables, files);

  await exportScoped(
    dir,
    "users",
    (args) => db.user.findMany(args),
    { organizationId },
    tables,
    files,
    USER_BACKUP_SELECT
  );
  await exportScoped(
    dir,
    "user-facilities",
    (args) => db.userFacility.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "facilities",
    (args) => db.hospital.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "departments",
    (args) => db.department.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "equipment",
    (args) => db.equipment.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "manufacturers",
    (args) => db.manufacturer.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "vendors",
    (args) => db.vendor.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "service-contracts",
    (args) => db.serviceContract.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "work-orders",
    (args) => db.workOrder.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "work-order-events",
    (args) => db.workOrderEvent.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "pm-procedure-templates",
    (args) => db.pmProcedureTemplate.findMany(args),
    { organizationId },
    tables,
    files
  );
  await exportScoped(
    dir,
    "pm-procedure-steps",
    (args) => db.pmProcedureStep.findMany(args),
    { template: { organizationId } },
    tables,
    files
  );
  await exportScoped(
    dir,
    "pm-procedure-seed-dismissals",
    (args) => db.pmProcedureSeedDismissal.findMany(args),
    { organizationId },
    tables,
    files
  );

  const counter = await db.counter.findUnique({
    where: { id: `wo:${organizationId}` },
  });
  const counters = counter ? [omitSecretFields(toPlain(counter))] : [];
  await writeTableFiles(dir, "counters", counters, tables, files);

  const manifest: OrgBackupManifest = {
    formatVersion: 1,
    exportedAt: now.toISOString(),
    organizationId: org.id,
    organizationName: org.name,
    organizationSlug: org.slug,
    exportedBy: {
      userId: opts.exportedBy.userId,
      username: opts.exportedBy.username ?? null,
      role: opts.exportedBy.role,
    },
    tables,
    files: [],
    excludedFields: [
      "User.passwordHash",
      ...SECRET_FIELD_NAMES.map((k) => `*.${k}`),
    ],
    notes: [
      "Every table is scoped to the signed-in user's organization.",
      "User password hashes and other secret fields are omitted.",
      "hospitals are exported as facilities.json / facilities.csv.",
      "Customer facility assignments are exported as user-facilities.",
      ...notes,
    ],
  };

  const readme = buildReadme(manifest);
  await writeFile(join(dir, "README.txt"), readme, "utf8");

  const manifestWithFiles: OrgBackupManifest = {
    ...manifest,
    files: [...files, "README.txt", "manifest.json"].sort(),
  };
  await writeFile(
    join(dir, "manifest.json"),
    JSON.stringify(manifestWithFiles, null, 2) + "\n",
    "utf8"
  );
  return manifestWithFiles;
}

async function exportScoped(
  dir: string,
  table: string,
  findMany: CursorFindMany<Record<string, unknown>>,
  where: unknown,
  tables: Record<string, number>,
  files: string[],
  select?: unknown
): Promise<void> {
  const jsonOut = createWriteStream(join(dir, `${table}.json`), {
    encoding: "utf8",
  });
  const csvOut = createWriteStream(join(dir, `${table}.csv`), {
    encoding: "utf8",
  });
  const write = (stream: typeof jsonOut, chunk: string) =>
    writeToStream(stream, chunk);

  await write(jsonOut, "[\n");
  let count = 0;
  let columns: string[] | null = null;
  let cursor: string | undefined;

  for (;;) {
    const raw = await findMany({
      where,
      take: ORG_BACKUP_BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: "asc" },
      ...(select ? { select } : {}),
    });
    if (raw.length === 0) break;
    const rows = raw.map((row) => omitSecretFields(toPlain(row)));
    assertNoSecretKeys(rows, table);
    if (!columns) {
      columns = collectColumns(rows);
      await write(csvOut, columns.map(csvEscape).join(",") + "\n");
    }
    for (const row of rows) {
      await write(jsonOut, (count === 0 ? "  " : ",\n  ") + JSON.stringify(row));
      await write(
        csvOut,
        columns.map((col) => csvEscape(row[col])).join(",") + "\n"
      );
      count += 1;
    }
    if (raw.length < ORG_BACKUP_BATCH) break;
    const lastId = raw[raw.length - 1]?.id;
    if (typeof lastId !== "string") {
      throw new Error("Backup query returned a row without a string id");
    }
    cursor = lastId;
  }

  await write(jsonOut, count ? "\n]\n" : "]\n");
  jsonOut.end();
  csvOut.end();
  await Promise.all([finished(jsonOut), finished(csvOut)]);
  tables[table] = count;
  files.push(`${table}.json`, `${table}.csv`);
}

async function writeTableFiles(
  dir: string,
  table: string,
  rows: Record<string, unknown>[],
  tables: Record<string, number>,
  files: string[]
): Promise<void> {
  assertNoSecretKeys(rows, table);
  tables[table] = rows.length;
  await writeFile(
    join(dir, `${table}.json`),
    rows.length
      ? "[\n" +
          rows.map((row) => "  " + JSON.stringify(row)).join(",\n") +
          "\n]\n"
      : "[]\n",
    "utf8"
  );
  await writeFile(join(dir, `${table}.csv`), rowsToCsv(rows), "utf8");
  files.push(`${table}.json`, `${table}.csv`);
}

async function writeToStream(
  stream: ReturnType<typeof createWriteStream>,
  chunk: string
): Promise<void> {
  if (!stream.write(chunk)) {
    await new Promise<void>((resolve, reject) => {
      const onDrain = () => {
        stream.off("error", onError);
        resolve();
      };
      const onError = (err: Error) => {
        stream.off("drain", onDrain);
        reject(err);
      };
      stream.once("drain", onDrain);
      stream.once("error", onError);
    });
  }
}

function toPlain(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
}

function assertNoSecretKeys(
  rows: Record<string, unknown>[],
  label: string
): void {
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (SECRET_FIELD_SET.has(key)) {
        throw new Error(`Refusing to export secret field ${key} on ${label}`);
      }
    }
  }
}

function extractLogo(
  dataUrl: string | null | undefined
): { ext: string; bytes: Buffer } | null {
  if (!dataUrl) return null;
  const match = /^data:image\/([a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) return null;
  let ext = match[1].toLowerCase();
  if (ext === "jpeg") ext = "jpg";
  if (ext === "svg+xml") ext = "svg";
  ext = ext.replace(/[^a-z0-9]+/g, "") || "bin";
  try {
    return { ext, bytes: Buffer.from(match[2], "base64") };
  } catch {
    return null;
  }
}

function buildReadme(manifest: OrgBackupManifest): string {
  const lines = [
    "MEUT organization backup",
    "========================",
    "",
    `Exported at: ${manifest.exportedAt}`,
    `Organization: ${manifest.organizationName} (${manifest.organizationSlug})`,
    `Organization ID: ${manifest.organizationId}`,
    `Exported by: ${manifest.exportedBy.username ?? manifest.exportedBy.userId} (${manifest.exportedBy.role})`,
    "",
    "This archive is a full export of one organization. Each table is included",
    "as pretty-printed JSON and as CSV. User password hashes and other secrets",
    "are not included. Facilities are stored as facilities.json / facilities.csv.",
    "",
    "Row counts",
    "----------",
  ];
  for (const [table, count] of Object.entries(manifest.tables)) {
    lines.push(`  ${table}: ${count}`);
  }
  lines.push(
    "",
    "See manifest.json for the complete file list and metadata.",
    ""
  );
  return lines.join("\n");
}
