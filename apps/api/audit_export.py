"""Shared Compliance & Traceability Audit Bundle builder for API and CLI."""
from __future__ import annotations

from pathlib import Path
import time
from typing import Any, Dict, Optional

from apps.api.cortex.graph import TarsGraph
from apps.api.cortex.invariants import InvariantsEngine
from apps.api.ingestion.action_hub import action_hub_repo
from apps.api.licensing import verify_license


def build_audit_bundle(
    *,
    scan_path: Optional[str] = None,
    invariants_engine: Optional[InvariantsEngine] = None,
    graph_engine: Optional[TarsGraph] = None,
) -> Dict[str, Any]:
    """Assembles a portable JSON audit report linking decisions, rules, tasks, and reviews."""
    engine = invariants_engine or InvariantsEngine()
    graph = graph_engine or TarsGraph()

    decisions = graph.get_all_decisions()
    invariants = engine.get_enriched_invariants()
    actions = [item.model_dump() for item in action_hub_repo.list_all()]
    reviews = action_hub_repo.list_task_reviews(before=None, limit=100)
    license_info = verify_license().to_dict()

    scan_summary = None
    if scan_path:
        target = Path(scan_path).resolve()
        scan_summary = engine.scan_workspace(target_dir=str(target), allow_external=True)

    return {
        "schema_version": "1.0",
        "generated_at": int(time.time()),
        "license": license_info,
        "decisions_count": len(decisions),
        "invariants_count": len(invariants),
        "custom_invariants_count": sum(1 for inv in invariants if inv.get("custom")),
        "tasks_count": len(actions),
        "reviews_count": len(reviews),
        "decisions": decisions,
        "invariants": invariants,
        "tasks": actions,
        "reviews": reviews,
        **({"workspace_scan": scan_summary} if scan_summary is not None else {}),
    }
