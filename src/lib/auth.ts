import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { customerFacilityIdsFromAssignments } from "./customer-facilities";

type FacilityAssignmentUser = {
  role: string;
  organizationId: string;
  hospitalId: string | null;
  facilities: { hospitalId: string; organizationId: string }[];
};

/** Join rows in this org, otherwise the legacy User.hospitalId when it still belongs here. */
async function facilityIdsForLoginUser(
  user: FacilityAssignmentUser
): Promise<string[]> {
  const linkIds = user.facilities
    .filter((link) => link.organizationId === user.organizationId)
    .map((link) => link.hospitalId);
  const fromLinks = customerFacilityIdsFromAssignments(user.role, linkIds, null);
  if (fromLinks.length > 0 || user.role !== "CUSTOMER" || !user.hospitalId) {
    return fromLinks;
  }
  const hospital = await prisma.hospital.findFirst({
    where: { id: user.hospitalId, organizationId: user.organizationId },
    select: { id: true },
  });
  return hospital ? [hospital.id] : [];
}

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.username || !credentials?.password) return null;
        const user = await prisma.user.findUnique({
          where: { username: credentials.username },
          include: {
            organization: true,
            facilities: {
              select: { hospitalId: true, organizationId: true },
              orderBy: { createdAt: "asc" },
            },
          },
        });
        if (!user || !user.active) return null;
        if (!user.organization?.active) return null;
        const ok = await bcrypt.compare(
          credentials.password,
          user.passwordHash
        );
        if (!ok) return null;
        const facilityIds = await facilityIdsForLoginUser(user);
        return {
          id: user.id,
          name: user.name,
          email: user.email ?? undefined,
          role: user.role,
          canAddPortalUsers: user.canAddPortalUsers === true,
          username: user.username,
          techId: user.techId ?? undefined,
          hospitalId: facilityIds[0] ?? user.hospitalId ?? undefined,
          facilityIds,
          organizationId: user.organizationId,
          organizationName: user.organization.name,
          organizationSlug: user.organization.slug,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      // Re-check on every session read: a deactivated user or organization loses
      // access immediately instead of keeping a 30-day token.
      if (!user && token.sub) {
        const current = await prisma.user.findUnique({
          where: { id: token.sub },
          select: {
            active: true,
            role: true,
            canAddPortalUsers: true,
            hospitalId: true,
            organizationId: true,
            organization: { select: { active: true } },
            facilities: {
              select: { hospitalId: true, organizationId: true },
              orderBy: { createdAt: "asc" },
            },
          },
        });
        if (!current || !current.active || !current.organization?.active) {
          return { invalid: true } as typeof token;
        }
        // Facility edits and role changes apply on the next request.
        const facilityIds = await facilityIdsForLoginUser(current);
        token.role = current.role;
        token.canAddPortalUsers = current.canAddPortalUsers === true;
        token.facilityIds = facilityIds;
        if (current.role === "CUSTOMER") {
          token.hospitalId = facilityIds[0];
        } else {
          token.hospitalId = undefined;
        }
      }
      if (user) {
        const u = user as {
          role?: string;
          canAddPortalUsers?: boolean;
          username?: string;
          techId?: string;
          hospitalId?: string;
          facilityIds?: string[];
          organizationId?: string;
          organizationName?: string;
          organizationSlug?: string;
        };
        token.role = u.role;
        token.canAddPortalUsers = u.canAddPortalUsers === true;
        token.username = u.username;
        token.techId = u.techId;
        token.hospitalId = u.hospitalId;
        token.facilityIds = u.facilityIds ?? [];
        token.organizationId = u.organizationId;
        token.organizationName = u.organizationName;
        token.organizationSlug = u.organizationSlug;
      }
      return token;
    },
    async session({ session, token }) {
      if ((token as { invalid?: boolean }).invalid) {
        return { ...session, user: undefined } as unknown as typeof session;
      }
      if (session.user) {
        session.user.id = token.sub;
        session.user.role = token.role as string;
        session.user.canAddPortalUsers = token.canAddPortalUsers === true;
        session.user.username = token.username as string;
        session.user.techId = token.techId as string;
        session.user.hospitalId = token.hospitalId as string | undefined;
        session.user.facilityIds = Array.isArray(token.facilityIds)
          ? (token.facilityIds as string[])
          : [];
        session.user.organizationId = token.organizationId as string;
        session.user.organizationName = token.organizationName as string;
        session.user.organizationSlug = token.organizationSlug as string;
      }
      return session;
    },
  },
};
