import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "../database.types";
import { ADMIN_COOKIE, LINK_COOKIE, adminCookieDueForRenewal, adminCookieKey, adminCookieOptions, makeAdminCookie, makeLinkCookie, readAdminCookie, readLinkCookie } from "../admin/gate";

const PROTECTED = ["/dashboard", "/onboarding"];
const AUTH_PAGES = ["/login", "/signup"];

/** Refreshes the auth session on every request and guards private routes. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  // Do not put code between createServerClient and getClaims().
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;

  // Admin pages: unlock on the admin page, remembering where they were headed
  // (e.g. a safety-alert email link). Every admin page and action also checks
  // the signed console cookie and the admin role itself; this is the front door.
  const isAdminPage = (path === "/admin" || path.startsWith("/admin/")) && path !== "/admin/login";
  if (isAdminPage) {
    const raw = request.cookies.get(ADMIN_COOKIE)?.value;
    const key = adminCookieKey();
    const owner = signedIn ? readAdminCookie(raw, key) : null;
    if (!owner || owner !== data?.claims?.sub) {
      const to = request.nextUrl.clone();
      to.pathname = "/admin/login";
      to.search = path === "/admin" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
      return copyCookies(response, NextResponse.redirect(to));
    }
    // Stay signed in while the console is in use: once a day, swap the cookie
    // for a fresh 30-day one. A console left alone for 30 days asks again.
    if (raw && key && adminCookieDueForRenewal(raw)) {
      response.cookies.set(ADMIN_COOKIE, makeAdminCookie(owner, key), adminCookieOptions());
      const link = readLinkCookie(request.cookies.get(LINK_COOKIE)?.value, key);
      if (link?.adminId === owner) response.cookies.set(LINK_COOKIE, makeLinkCookie(link, key), adminCookieOptions());
    }
  }

  // The person using the console may also be a tutor (src/lib/admin/switch.ts).
  const adminHere = () => signedIn && readAdminCookie(request.cookies.get(ADMIN_COOKIE)?.value, adminCookieKey()) === data?.claims?.sub;
  // A link to a tutor page (from a lesson email, say) opened while in the console: offer the switch instead of losing the page.
  const tutorHome = path === "/dashboard" && request.nextUrl.searchParams.get("from") !== "app"; // the installed app opens on whichever side they were on
  if ((tutorHome || path.startsWith("/dashboard/")) && adminHere() && readLinkCookie(request.cookies.get(LINK_COOKIE)?.value, adminCookieKey())?.adminId === data?.claims?.sub) {
    const to = request.nextUrl.clone();
    to.pathname = "/switch";
    to.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return copyCookies(response, NextResponse.redirect(to));
  }
  if (!signedIn && PROTECTED.some((p) => path === p || path.startsWith(`${p}/`))) {
    const to = request.nextUrl.clone();
    to.pathname = "/login";
    to.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return copyCookies(response, NextResponse.redirect(to));
  }
  // An admin adding their tutor account signs in to it (or creates it) without leaving the console first.
  const addingTutor = AUTH_PAGES.includes(path) && request.nextUrl.searchParams.get("add") === "tutor" && adminHere();
  if (signedIn && AUTH_PAGES.includes(path) && !addingTutor) {
    const to = request.nextUrl.clone();
    to.pathname = adminHere() ? "/admin" : "/dashboard";
    to.search = "";
    return copyCookies(response, NextResponse.redirect(to));
  }
  return response;
}

function copyCookies(from: NextResponse, to: NextResponse) {
  from.cookies.getAll().forEach((c) => to.cookies.set(c));
  from.headers.forEach((v, k) => {
    if (k.toLowerCase() !== "set-cookie" && !to.headers.has(k)) to.headers.set(k, v);
  });
  return to;
}
