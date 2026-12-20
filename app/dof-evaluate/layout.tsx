import TestPagesGate from "@/components/TestPagesGate";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <TestPagesGate>{children}</TestPagesGate>;
}
