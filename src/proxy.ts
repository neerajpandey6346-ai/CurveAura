import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/env";

const AUTH_PAGES = ["/login", "/signup", "/forgot-password"];
const isPublic = (path: string) =>
  path === "/" || path.startsWith("/auth/") || AUTH_PAGES.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Refreshes the Supabase session cookie and does the optimistic redirect
 * between signed-in and signed-out areas. API routes do their own
 * authoritative check and answer 401, so they are never redirected here.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!supabaseConfigured) return response;

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;

  const redirect = (to: string) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = "";
    const res = NextResponse.redirect(url);
    for (const cookie of response.cookies.getAll()) res.cookies.set(cookie);
    return res;
  };

  if (path.startsWith("/api/")) return response;
  if (!data.user && !isPublic(path)) return redirect("/login");
  if (data.user && (path === "/" || AUTH_PAGES.includes(path))) return redirect("/home");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
