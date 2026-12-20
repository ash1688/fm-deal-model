import type { Metadata } from "next";
import Link from "next/link";
import SaveSwitcher from "@/components/SaveSwitcher";
import EvaluateLink from "@/components/EvaluateLink";
import { getActiveSave, saveInfo, SAVES } from "@/lib/saves";
import { getAppPrefs } from "@/lib/appPrefs";
import "./globals.css";

// The active save is read from disk on every request, so the nav always shows the right one.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "FM Deal Maker",
  description: "Brighton-style transfer valuation and deal structuring for Football Manager",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>
        <nav className="nav">
          <div className="brand">
            FM <span>Deal</span> Maker
          </div>
          <span className={`mode mode-${getActiveSave()}`} title="Which FM save the app is working in">
            {saveInfo(getActiveSave()).label}
          </span>
          <EvaluateLink />
          <Link href="/players">Players</Link>
          <Link href="/ingest/players">Player ingest</Link>
          <Link href="/ingest/transfers">Transfer ingest</Link>
          <Link href="/logger">Logger import</Link>
          <Link href="/bids">Bid log</Link>
          <Link href="/insights">Insights</Link>
          <Link href="/ca">CA model</Link>
          {getAppPrefs().testPages && (
            <>
              <Link href="/dof-evaluate">DOF evaluate</Link>
              <Link href="/dof-test">DOF test</Link>
              <Link href="/clause-test">Clause test</Link>
            </>
          )}
          <Link href="/settings">Settings</Link>
          <SaveSwitcher active={getActiveSave()} saves={SAVES} />
        </nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
