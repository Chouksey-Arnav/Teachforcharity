"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * The hidden way into the admin console: right-click on empty space anywhere
 * on the site and it opens /admin/login.
 *
 * This is only a door, not a lock. Anyone who lands on /admin/login still has
 * to sign in with an admin account's password and a two-factor code, and the
 * database refuses admin data to every other session on its own.
 *
 * It stays out of the way of a normal right-click:
 * - only on devices with a mouse (a long press on a phone does nothing new),
 * - never over links, buttons, form fields, pictures, media or anything
 *   clickable, never over text, and never while text is selected,
 * - holding Shift always gives the browser's own menu,
 * - and it is off inside the console itself.
 */
const INTERACTIVE =
  'a, button, input, textarea, select, option, label, summary, details, img, picture, video, audio, canvas, svg, iframe, [contenteditable], [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="switch"], [role="textbox"]';

export function AdminDoor() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (pathname?.startsWith("/admin")) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;

    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || e.shiftKey || e.button !== 2) return;
      if (!isEmptySpace(e)) return;
      e.preventDefault();
      router.push("/admin/login");
    };
    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  }, [pathname, router]);

  return null;
}

/** True when the pointer is over background: no text, nothing interactive, nothing selected. */
export function isEmptySpace(e: MouseEvent): boolean {
  const target = e.target;
  if (!(target instanceof Element)) return false;
  if (target.closest(INTERACTIVE)) return false;
  if (getComputedStyle(target).cursor === "pointer") return false;
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && selection.toString().trim()) return false;
  return !overText(target, e.clientX, e.clientY);
}

/** Is the point inside the painted box of any non-blank text directly under the target? */
function overText(target: Element, x: number, y: number): boolean {
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
  }
  return false;
}
