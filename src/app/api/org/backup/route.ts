import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { PassThrough, Readable } from "node:stream";
import { authOptions } from "@/lib/auth";
import {
  backupDownloadFilename,
  canDownloadOrgBackup,
  streamOrgBackupZip,
  type BackupDb,
} from "@/lib/org-backup";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET — supervisor (or CREATOR platform owner) downloads a full export of
 * the organization on their session. organizationId is taken only from the
 * session, never from the query string.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canDownloadOrgBackup(session.user.role)) {
    return NextResponse.json(
      { error: "Supervisor access required" },
      { status: 403 }
    );
  }
  const organizationId = session.user.organizationId;
  if (!organizationId) {
    return NextResponse.json(
      { error: "No organization on session" },
      { status: 403 }
    );
  }

  const org = await prisma.organization.findFirst({
    where: { id: organizationId },
    select: { id: true, slug: true, name: true },
  });
  if (!org) {
    return NextResponse.json(
      { error: "Organization not found" },
      { status: 404 }
    );
  }

  const filename = backupDownloadFilename(org.slug, new Date());
  const pass = new PassThrough();
  const body = Readable.toWeb(pass) as unknown as ReadableStream<Uint8Array>;

  void streamOrgBackupZip({
    db: prisma as unknown as BackupDb,
    organizationId: org.id,
    exportedBy: {
      userId: session.user.id,
      username: session.user.username ?? null,
      role: session.user.role ?? "SUPERVISOR",
    },
    out: pass,
  }).catch((err) => {
    console.error("[org/backup]", err);
    pass.destroy(err instanceof Error ? err : new Error("Backup failed"));
  });

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
