import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";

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
          include: { organization: true },
        });
        if (!user || !user.active) return null;
        if (!user.organization?.active) return null;
        const ok = await bcrypt.compare(
          credentials.password,
          user.passwordHash
        );
        if (!ok) return null;
        return {
          id: user.id,
          name: user.name,
          email: user.email ?? undefined,
          role: user.role,
          username: user.username,
          techId: user.techId ?? undefined,
          hospitalId: user.hospitalId ?? undefined,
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
          select: { active: true, organization: { select: { active: true } } },
        });
        if (!current || !current.active || !current.organization?.active) {
          return { invalid: true } as typeof token;
        }
      }
      if (user) {
        const u = user as {
          role?: string;
          username?: string;
          techId?: string;
          hospitalId?: string;
          organizationId?: string;
          organizationName?: string;
          organizationSlug?: string;
        };
        token.role = u.role;
        token.username = u.username;
        token.techId = u.techId;
        token.hospitalId = u.hospitalId;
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
        session.user.username = token.username as string;
        session.user.techId = token.techId as string;
        session.user.hospitalId = token.hospitalId as string | undefined;
        session.user.organizationId = token.organizationId as string;
        session.user.organizationName = token.organizationName as string;
        session.user.organizationSlug = token.organizationSlug as string;
      }
      return session;
    },
  },
};
