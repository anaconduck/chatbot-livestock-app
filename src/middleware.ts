import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Static files and internal routes bypass
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/images") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  // Redirect any legacy /admin/login directly to unified /login
  if (pathname === "/admin/login") {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const isDemoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
  const rawRoleCookie =
    request.cookies.get("tanyaternak_role")?.value ||
    request.cookies.get("chickyai_role")?.value;
  const hasSupabaseSession = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-") && Boolean(cookie.value));

  // Di luar mode demo, cookie role hanya dianggap aktif jika disertai sesi cookie Supabase (sb-*)
  const effectiveRole =
    isDemoMode || hasSupabaseSession ? rawRoleCookie : undefined;

  // 1. STRICT ADMIN ROLE LOCK:
  // Jika akun adalah ADMIN dan belum logout, ADMIN HANYA BISA MENGAKSES /admin/*
  if (effectiveRole === "ADMIN") {
    if (!pathname.startsWith("/admin")) {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
    return NextResponse.next();
  }

  // 2. PROTEKSI ROUTE ADMIN (/admin/*)
  if (pathname.startsWith("/admin")) {
    if (!effectiveRole) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (effectiveRole !== "ADMIN") {
      // Regular user yang mencoba masuk ke admin -> redirect ke /dashboard
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }

    return NextResponse.next();
  }

  // 3. JIKA USER BIASA SUDAH LOGIN MEMBUKA /login ATAU /register -> redirect ke /dashboard
  if (
    effectiveRole === "USER" &&
    (pathname === "/login" || pathname === "/register")
  ) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // 4. PROTECTED USER ROUTES (/dashboard, /chat, /profile)
  const isProtectedUserRoute =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/chat") ||
    pathname.startsWith("/profile");

  if (isProtectedUserRoute) {
    if (!effectiveRole) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - api routes
     * - _next/static, _next/image
     * - images, favicon, static files
     */
    "/((?!api|_next/static|_next/image|images|favicon.ico|.*\\..*).*)",
  ],
};
