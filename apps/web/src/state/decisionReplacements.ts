import type { DecisionItem } from '../types/contracts';

export function indexDecisionReplacements(decisions: DecisionItem[]) {
  const index = new Map<string, DecisionItem[]>();
  for (const decision of decisions) {
    const successor = decision.superseded_by;
    if (!successor || decision.lifecycle_status?.toUpperCase() !== 'SUPERSEDED') continue;
    const predecessors = index.get(successor) ?? [];
    predecessors.push(decision);
    index.set(successor, predecessors);
  }
  return index;
}

export function getDecisionPredecessors(id: string, replacements: Map<string, DecisionItem[]>) {
  const predecessors = new Map<string, DecisionItem>();
  const queue = [...(replacements.get(id) ?? [])];
  for (const decision of queue) {
    if (decision.id === id || predecessors.has(decision.id)) continue;
    predecessors.set(decision.id, decision);
    queue.push(...(replacements.get(decision.id) ?? []));
  }
  return predecessors;
}
