import { SwimlanePhase, WorkflowNode } from "./entities";

export const ONTOLOGY_VERSION = "ont-v1.5.0";
export const POLICY_VERSION = "pol-v1.5.0";
export const QUARANTINE_CAP_RATIO = 0.02;

export const CANONICAL_NOUNS = new Set([
  "Intent",
  "SLA",
  "RTM",
  "TestSuite",
  "ApprovalLedger",
  "CodeArtifact",
  "QAReport",
]);

export const PHASE_ALLOWED_SLICES: Record<SwimlanePhase, ReadonlySet<string>> = {
  S1: new Set(["Intent", "SLA"]),
  S2: new Set(["Intent", "SLA", "RTM", "TestSuite"]),
  S3: new Set(["RTM", "TestSuite", "ApprovalLedger", "QAReport"]),
  S4: new Set(["RTM", "TestSuite", "CodeArtifact"]),
  S5: new Set(["SLA", "ApprovalLedger", "CodeArtifact", "QAReport"]),
};

export class OntologyViolationError extends Error {
  public readonly code = "ONTOLOGY_SLICE_FORBIDDEN";
  constructor(message: string, public readonly details: Record<string, unknown> = {}) {
    super(message);
    this.name = "OntologyViolationError";
  }
}

export class OntologySlicePolicy {
  static validateSlice(phase: string, slice: string[]): void {
    if (!Object.prototype.hasOwnProperty.call(PHASE_ALLOWED_SLICES, phase)) {
      throw new OntologyViolationError(`Unknown RIMORA swimlane phase '${phase}'`, { phase });
    }
    if (!Array.isArray(slice) || slice.length === 0) {
      throw new OntologyViolationError(`Ontology slice for phase '${phase}' must be non-empty`, { phase });
    }

    const allowed = PHASE_ALLOWED_SLICES[phase as SwimlanePhase];
    for (const noun of slice) {
      if (!CANONICAL_NOUNS.has(noun)) {
        throw new OntologyViolationError(`Unknown ontology noun '${noun}' (not registered in ${ONTOLOGY_VERSION})`, {
          phase,
          noun,
        });
      }
      if (!allowed.has(noun)) {
        throw new OntologyViolationError(
          `Noun '${noun}' is forbidden in swimlane phase '${phase}'. Allowed: [${Array.from(allowed).join(", ")}]`,
          { phase, noun, allowed: Array.from(allowed) }
        );
      }
    }
  }

  static validateWorkflowNodes(nodes: WorkflowNode[]): void {
    if (!Array.isArray(nodes) || nodes.length === 0) {
      throw new OntologyViolationError("Workflow must contain at least one StateGraph node");
    }
    for (const node of nodes) {
      OntologySlicePolicy.validateSlice(node.data.phase, node.data.ontologySlice);
      if (node.data.kind === "tdd_coder" && node.data.ontologySlice.includes("ApprovalLedger")) {
        throw new OntologyViolationError(
          `Node '${node.id}' (tdd_coder) cannot access ApprovalLedger directly`,
          { nodeId: node.id }
        );
      }
    }
  }
}
