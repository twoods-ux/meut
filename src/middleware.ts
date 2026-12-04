import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

const STAFF_PREFIXES = [
  "/dashboard",
  "/equipment",
  "/facilities",
  "/contracts",
  "/technicians",
  "/quick-entry",
  "/quick-close",
  "/cm-work-orders",
  "/pm-work-orders",
  "/pm-procedures",
  "/reports",
  "/settings",
];

export default withAuth(
  function middleware(req) {
    const role = req.nextauth.token?.role as string | undefined;
    const path = req.nextUrl.pathname;
    const isPortal = path === "/portal" || path.startsWith("/portal/");
    const isStaffRoute = STAFF_PREFIXES.some(
      (p) => path === p || path.startsWith(p + "/")
    );

    if (role === "CUSTOMER" && isStaffRoute) {
      return NextResponse.redirect(new URL("/portal/inventory", req.url));
    }
    if (role !== "CUSTOMER" && isPortal) {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: ({ token }) =>
        !!token && !(token as { invalid?: boolean }).invalid,
    },
  }
);

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/equipment/:path*",
    "/facilities/:path*",
    "/contracts/:path*",
    "/technicians/:path*",
    "/quick-entry",
    "/quick-entry/:path*",
    "/quick-close",
    "/quick-close/:path*",
    "/cm-work-orders/:path*",
    "/pm-work-orders/:path*",
    "/pm-procedures",
    "/pm-procedures/:path*",
    "/reports/:path*",
    "/settings/:path*",
    "/portal",
    "/portal/:path*",
  ],
};
