import Link from "next/link";
import { getAppPrefs } from "@/lib/appPrefs";

/** Wraps the DOF and clause test pages: while they're switched off in Settings, say where to switch them on. */
export default function TestPagesGate({ children }: { children: React.ReactNode }) {
  if (getAppPrefs().testPages) return <>{children}</>;
  return (
    <div className="panel">
      <h1>Test pages are off</h1>
      <p className="muted">
        The DOF evaluate, DOF test and Clause test pages are for running experiments, so they&apos;re hidden by default. Turn on{" "}
        <b>Show test pages</b> in <Link href="/settings">Settings</Link> to use them. Nothing recorded on them is lost while they&apos;re off.
      </p>
    </div>
  );
}
