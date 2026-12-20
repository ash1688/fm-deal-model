import Evaluator from "@/components/Evaluator";
import { getActiveSave } from "@/lib/saves";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <>
      <h1>Evaluate a player</h1>
      <Evaluator activeSave={getActiveSave()} />
    </>
  );
}
