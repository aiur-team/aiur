import type {Definition} from "./definition.mts";

const refresh = "Before finishing, refresh the request context and revise the plan when it changed.";

/** The built-in request ladder: one ticket climbs mock, prototype, implementation and verification. */
export const requestLadder: Definition = {
  version: 1,
  id: "request-ladder",
  stages: [
    {
      id: "mock", lane: "request", needs: [], optional: true,
      work: `Produce a mock of the requested outcome and report its artifact reference. ${refresh}`,
    },
    {
      id: "mock_review", lane: "request", needs: ["mock"], optional: true,
      gate: {question: "Is this mock ready for an in-engine prototype?", authority: "human_required", authority_basis: "product", return_to: ["mock"]},
    },
    {
      id: "prototype", lane: "request", needs: ["mock_review"], optional: true,
      work: `Build an in-engine prototype from the approved mock and report its artifact reference. ${refresh}`,
    },
    {
      id: "prototype_review", lane: "request", needs: ["prototype"], optional: true,
      gate: {question: "Is this prototype ready for implementation?", authority: "human_required", authority_basis: "product", return_to: ["prototype", "mock"]},
    },
    {
      id: "implementation", lane: "request", needs: ["prototype_review"],
      work: `Implement the approved prototype, open the pull request and report its head. ${refresh}`,
    },
    {
      id: "implementation_review", lane: "request", needs: ["implementation"],
      gate: {question: "Does this implementation match the approved prototype?", authority: "human_required", authority_basis: "product", return_to: ["implementation", "prototype", "mock"]},
    },
    {
      id: "verification", lane: "request", needs: ["implementation_review"], milestone: "verify", verification: true,
      work: "Verify the implementation at its pull request head: run the required tests and confirm the handoff evidence. Report the head and the test command. Send the stage back to implementation when verification fails.",
    },
  ],
};
