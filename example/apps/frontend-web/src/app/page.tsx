import WorkflowCanvas from "../components/WorkflowCanvas";
import { ObservabilityPanel } from "../components/ObservabilityPanel";

export default function HomePage() {
  return (
    <div className="flex flex-col gap-4">
      <WorkflowCanvas />
      <div className="px-4 pb-6">
        <ObservabilityPanel />
      </div>
    </div>
  );
}
