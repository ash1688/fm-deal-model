"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * The nav's Evaluate link. Already on the Evaluate page, a normal link does nothing, so the last player's
 * screenshots and fields stayed put and the paste target stayed wherever it had got to. Here it starts a new player.
 */
export default function EvaluateLink() {
  const pathname = usePathname();
  return (
    <Link
      href="/"
      onClick={(e) => {
        if (pathname === "/" && !(e.metaKey || e.ctrlKey || e.shiftKey)) window.dispatchEvent(new Event("fm:new-player"));
      }}
    >
      Evaluate
    </Link>
  );
}
