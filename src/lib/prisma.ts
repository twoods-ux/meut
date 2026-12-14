import { PrismaClient } from "@prisma/client";
import { isTrialWriteBypassed } from "./trial-bypass";
import { isTrialReadOnly, TrialReadOnlyError } from "./trial-policy";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

const WRITE_OPS = new Set([
  "create",
  "createMany",
  "update",
  "updateMany",
  "upsert",
  "delete",
  "deleteMany",
]);

type WriteArgs = {
  where?: unknown;
  data?: unknown;
  create?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readOrgId(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  return typeof record.organizationId === "string" ? record.organizationId : null;
}

function explicitOrgIds(args: WriteArgs): string[] {
  const ids = new Set<string>();
  const fromWhere = readOrgId(args.where);
  if (fromWhere) ids.add(fromWhere);
  const where = asRecord(args.where);
  if (where) {
    for (const value of Object.values(where)) {
      const nested = readOrgId(value);
      if (nested) ids.add(nested);
    }
  }
  const dataValues = Array.isArray(args.data) ? args.data : [args.data, args.create];
  for (const value of dataValues) {
    if (Array.isArray(value)) {
      for (const row of value) {
        const id = readOrgId(row);
        if (id) ids.add(id);
      }
    } else {
      const id = readOrgId(value);
      if (id) ids.add(id);
    }
  }
  return Array.from(ids);
}

function counterOrgId(value: unknown): string | null {
  const record = asRecord(value);
  const id = record && typeof record.id === "string" ? record.id : null;
  if (!id?.startsWith("wo:")) return null;
  const orgId = id.slice(3);
  return orgId || null;
}

function rowId(where: unknown): string | null {
  const record = asRecord(where);
  if (!record || typeof record.id !== "string") return null;
  return record.id;
}

function templateIdOf(args: WriteArgs): string | null {
  for (const source of [args.data, args.where, args.create]) {
    const record = asRecord(source);
    if (record && typeof record.templateId === "string") return record.templateId;
  }
  return null;
}

async function organizationIdForRow(
  base: PrismaClient,
  model: string,
  id: string
): Promise<string | null> {
  switch (model) {
    case "Organization":
      return id;
    case "User":
      return (await base.user.findUnique({ where: { id }, select: { organizationId: true } }))
        ?.organizationId ?? null;
    case "UserFacility":
      return (
        await base.userFacility.findUnique({ where: { id }, select: { organizationId: true } })
      )?.organizationId ?? null;
    case "Hospital":
      return (await base.hospital.findUnique({ where: { id }, select: { organizationId: true } }))
        ?.organizationId ?? null;
    case "Department":
      return (await base.department.findUnique({ where: { id }, select: { organizationId: true } }))
        ?.organizationId ?? null;
    case "Equipment":
      return (await base.equipment.findUnique({ where: { id }, select: { organizationId: true } }))
        ?.organizationId ?? null;
    case "Manufacturer":
      return (await base.manufacturer.findUnique({ where: { id }, select: { organizationId: true } }))
        ?.organizationId ?? null;
    case "Vendor":
      return (await base.vendor.findUnique({ where: { id }, select: { organizationId: true } }))
        ?.organizationId ?? null;
    case "ServiceContract":
      return (
        await base.serviceContract.findUnique({ where: { id }, select: { organizationId: true } })
      )?.organizationId ?? null;
    case "WorkOrder":
      return (await base.workOrder.findUnique({ where: { id }, select: { organizationId: true } }))
        ?.organizationId ?? null;
    case "WorkOrderEvent":
      return (
        await base.workOrderEvent.findUnique({ where: { id }, select: { organizationId: true } })
      )?.organizationId ?? null;
    case "PmProcedureTemplate":
      return (
        await base.pmProcedureTemplate.findUnique({
          where: { id },
          select: { organizationId: true },
        })
      )?.organizationId ?? null;
    case "PmProcedureSeedDismissal":
      return (
        await base.pmProcedureSeedDismissal.findUnique({
          where: { id },
          select: { organizationId: true },
        })
      )?.organizationId ?? null;
    case "PmProcedureStep": {
      const step = await base.pmProcedureStep.findUnique({
        where: { id },
        select: { template: { select: { organizationId: true } } },
      });
      return step?.template.organizationId ?? null;
    }
    default:
      return null;
  }
}

async function organizationIdsForWrite(
  base: PrismaClient,
  model: string,
  args: WriteArgs
): Promise<string[]> {
  if (model === "Counter") {
    const id = counterOrgId(args.where) || counterOrgId(args.data) || counterOrgId(args.create);
    return id ? [id] : [];
  }
  const explicit = explicitOrgIds(args);
  if (explicit.length > 0) return explicit;
  if (model === "PmProcedureStep") {
    const templateId = templateIdOf(args);
    if (templateId) {
      const template = await base.pmProcedureTemplate.findUnique({
        where: { id: templateId },
        select: { organizationId: true },
      });
      return template ? [template.organizationId] : [];
    }
  }
  if (model === "Organization" && (args.data || args.create) && !args.where) {
    return [];
  }
  const id = rowId(args.where);
  if (!id) return [];
  const orgId = await organizationIdForRow(base, model, id);
  return orgId ? [orgId] : [];
}

function createClient(): PrismaClient {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

  const extended = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!WRITE_OPS.has(operation) || isTrialWriteBypassed()) {
            return query(args);
          }
          const orgIds = await organizationIdsForWrite(base, model, args as WriteArgs);
          if (orgIds.length === 0) return query(args);
          const orgs = await base.organization.findMany({
            where: { id: { in: orgIds } },
            select: {
              slug: true,
              tier: true,
              trialStatus: true,
              trialEndsAt: true,
            },
          });
          if (orgs.some((org) => isTrialReadOnly(org))) {
            throw new TrialReadOnlyError();
          }
          return query(args);
        },
      },
    },
  });

  return extended as unknown as PrismaClient;
}

export const prisma = globalForPrisma.prisma || createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
