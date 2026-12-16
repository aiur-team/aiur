# Early rewrite research

The December 15, 2026 review asked which parts of Aiur could work independently and how another product would adopt them. This archive preserves the evidence and proposed checks from the first architecture review, the component workbook and the Open Game Maker integration study. For the later 78 proposed component owners, use the [current plan](../README.md).

## What the numbers count

| Snapshot | Unit of analysis | Where to look |
| --- | --- | --- |
| Existing system | 67 registry IDs at the reviewed revision | [Manifest descriptions, status and related uses](registry.md) |
| First analysis | 54 responsibilities across 12 groups | [Owner map and proposed changes](responsibilities.md) |
| Capability inventory | 96 use cases with 30 suggested skill names | [Independent uses, implementation gaps and caller guidance](catalog.md) |
| Consumer review | 14 decisions for Open Game Maker | [Proposals and acceptance tests](ogm-proposals.md) |

One responsibility can support several uses, and one use can depend on several registry entries. Comparing these counts does not measure code reduction. The archive retains earlier vocabulary for traceability. In the later design a **Request** asks for a decision, and a **Command** is the response.

## Evidence outside the catalog

- [Architecture review](architecture.md) covers the code-size reconstruction, incident and delivery samples, development checks, a proposed standalone runner, Gas City comparisons, lifecycle ownership, ten operational priorities and four proposed work items.
- [Transition permissions](transition-writers.tsv) preserves the 102 directed pairs and 549 combinations of source, destination and writer from the review. The 33 writer tags describe authority in the rules. Measuring actual traffic requires a separate trace.
- [Open Game Maker integration study](ogm-integration.md) covers prewarming, configuration, shared dashboard behavior, controller compatibility tests, release policies, repeat requests and consumer adoption.

## Scope

The source material was a discussion draft. None of the workbook decisions had approval. Read issue status, measurements and compatibility results as observations at the cited revisions. The review did not run the proposed comparative trial. This edition retains public citations, generalizes private consumer examples and omits personal details, private links and interactive review controls.
