#!/usr/bin/env python
"""TARS Cortex CLI (Track 2: Graph, AST Sentinel & CI Guardrails).

Provides developer and CI commands for pre-commit verification, full-repo AST/regex
scanning, SARIF v2.1.0 Pull Request reporting, git hook installation, and audit export.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from typing import Any, Dict, List

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

ROOT_DIR = Path(__file__).resolve().parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

_HOOK_MARKER = "# Managed by TARS Architectural Sentinel"


def _load_invariants_engine():
    from apps.api.cortex.invariants import InvariantsEngine
    return InvariantsEngine()


def _load_graph():
    from apps.api.cortex.graph import TarsGraph
    return TarsGraph()


def _sarif_level(severity: str) -> str:
    sev = (severity or "HIGH").upper()
    if sev in {"CRITICAL", "HIGH"}:
        return "error"
    if sev == "MEDIUM":
        return "warning"
    return "note"


def _violation_to_dict(v: Any) -> Dict[str, Any]:
    if isinstance(v, dict):
        return {
            "rule_id": v.get("rule_id", ""),
            "rule_name": v.get("rule_name", ""),
            "violating_file": str(v.get("violating_file", "")).replace("\\", "/"),
            "line_number": max(1, int(v.get("line_number") or 1)),
            "rationale": v.get("rationale", ""),
            "suggested_refactor": v.get("suggested_refactor", ""),
            "adr_ref": v.get("adr_ref", ""),
            "observed_code": v.get("observed_code", ""),
        }
    return {
        "rule_id": v.rule_id,
        "rule_name": v.rule_name,
        "violating_file": str(v.violating_file).replace("\\", "/"),
        "line_number": max(1, int(v.line_number or 1)),
        "rationale": v.rationale,
        "suggested_refactor": v.suggested_refactor,
        "adr_ref": v.adr_ref,
        "observed_code": v.observed_code or "",
    }


def build_sarif_report(
    violations: List[Dict[str, Any]],
    invariants: List[Dict[str, Any]],
    *,
    target_label: str,
) -> Dict[str, Any]:
    """Builds a standard SARIF v2.1.0 report for GitHub Code Scanning & IDE integrations."""
    inv_meta = {inv.get("id"): inv for inv in invariants if inv.get("id")}
    seen_rules: Dict[str, Dict[str, Any]] = {}
    results: List[Dict[str, Any]] = []

    for v in violations:
        rid = v["rule_id"]
        meta = inv_meta.get(rid, {})
        severity = str(meta.get("severity", "HIGH")).upper()
        level = _sarif_level(severity)

        if rid not in seen_rules:
            seen_rules[rid] = {
                "id": rid,
                "name": v["rule_name"] or meta.get("name", rid),
                "shortDescription": {"text": v["rule_name"] or meta.get("name", rid)},
                "fullDescription": {"text": v["rationale"] or meta.get("rationale", "TARS architectural invariant.")},
                "help": {"text": v["suggested_refactor"] or meta.get("suggested_refactor", "Follow linked ADR.")},
                "defaultConfiguration": {"level": level},
                "properties": {
                    "category": meta.get("category", "architecture"),
                    "severity": severity,
                    **({"adr_ref": v["adr_ref"]} if v.get("adr_ref") else {}),
                },
            }

        results.append({
            "ruleId": rid,
            "level": level,
            "message": {
                "text": f"[{rid}] {v['rule_name']}: {v['rationale']} Suggested fix: {v['suggested_refactor']}",
            },
            "locations": [
                {
                    "physicalLocation": {
                        "artifactLocation": {"uri": v["violating_file"], "uriBaseId": "%SRCROOT%"},
                        "region": {"startLine": v["line_number"]},
                    }
                }
            ],
        })

    return {
        "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "version": "2.1.0",
        "runs": [
            {
                "tool": {
                    "driver": {
                        "name": "TARS Architectural Sentinel",
                        "version": "1.0.0",
                        "rules": list(seen_rules.values()),
                    }
                },
                "automationDetails": {"id": f"tars-check/{target_label}"},
                "results": results,
            }
        ],
    }


def _emit_output(payload: str, output_path: str | None) -> None:
    if output_path:
        dest = Path(output_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(payload, encoding="utf-8")
    else:
        print(payload)


def cmd_check(args: argparse.Namespace) -> int:
    """Evaluates staged files, a single file, or an entire repository path."""
    engine = _load_invariants_engine()
    start = time.perf_counter()

    if args.file:
        target = Path(args.file)
        code = target.read_text(encoding="utf-8", errors="ignore")
        raw = engine.evaluate_code(str(target).replace("\\", "/"), code)
        violations = [_violation_to_dict(v) for v in raw]
        files_scanned = 1
        target_label = str(target)
    elif args.path:
        target = Path(args.path).resolve()
        if target.is_file():
            code = target.read_text(encoding="utf-8", errors="ignore")
            raw = engine.evaluate_code(target.name, code)
            violations = [_violation_to_dict(v) for v in raw]
            files_scanned = 1
        else:
            root_resolved = engine.root_dir.resolve()
            if target != root_resolved and target.is_relative_to(root_resolved):
                rel_target = str(target.relative_to(root_resolved)).replace("\\", "/")
                scan = engine.scan_workspace(target_dir=rel_target, max_files=args.max_files, allow_external=False)
            else:
                scan = engine.scan_workspace(target_dir=str(target), max_files=args.max_files, allow_external=True)
            violations = [_violation_to_dict(v) for v in scan["violations"]]
            files_scanned = scan["files_scanned"]
        target_label = str(args.path)
    else:
        raw = engine.check_staged()
        violations = [_violation_to_dict(v) for v in raw]
        files_scanned = None
        target_label = "staged"

    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)

    if args.format == "sarif":
        sarif = build_sarif_report(violations, engine.invariants, target_label=target_label)
        _emit_output(json.dumps(sarif, indent=2), args.output)
        return 1 if violations else 0

    if args.format == "json":
        summary = {
            "target": target_label,
            "files_scanned": files_scanned,
            "execution_time_ms": elapsed_ms,
            "violation_count": len(violations),
            "violations": violations,
        }
        _emit_output(json.dumps(summary, indent=2), args.output)
        return 1 if violations else 0

    if not violations:
        scope = f"{files_scanned} file(s)" if files_scanned is not None else "staged changes"
        msg = f"[TARS] [OK] Check PASSED ({scope}, {elapsed_ms:.2f}ms) - 0 violations."
        _emit_output(msg, args.output)
        return 0

    lines = [f"[TARS BLOCKED] Found {len(violations)} architectural violation(s) ({elapsed_ms:.2f}ms):"]
    for idx, v in enumerate(violations, start=1):
        lines.extend([
            f"\n[{idx}] {v['rule_id']}: {v['rule_name']}",
            f"    File: {v['violating_file']}:{v['line_number']}",
            f"    Rationale: {v['rationale']}",
            f"    Refactor: {v['suggested_refactor']}",
            f"    ADR: {v['adr_ref']}",
        ])
    _emit_output("\n".join(lines), args.output)
    return 1


def cmd_install_hook(args: argparse.Namespace) -> int:
    """Installs a local git pre-commit hook invoking `tars_cli.py check`."""
    repo = Path(args.repo).resolve()
    try:
        git_dir_raw = subprocess.check_output(
            ["git", "rev-parse", "--git-dir"],
            cwd=str(repo),
            stderr=subprocess.STDOUT,
            text=True,
        ).strip()
    except (subprocess.CalledProcessError, FileNotFoundError) as exc:
        print(f"[TARS] Error: '{repo}' is not a valid Git repository ({exc}).", file=sys.stderr)
        return 1

    git_dir = Path(git_dir_raw)
    if not git_dir.is_absolute():
        git_dir = (repo / git_dir).resolve()
    hooks_dir = git_dir / "hooks"
    hooks_dir.mkdir(parents=True, exist_ok=True)
    hook_file = hooks_dir / "pre-commit"

    if hook_file.exists():
        existing = hook_file.read_text(encoding="utf-8", errors="ignore")
        if _HOOK_MARKER not in existing and not args.force:
            print(
                f"[TARS] Refusing to overwrite existing pre-commit hook at {hook_file}. Pass --force to replace it.",
                file=sys.stderr,
            )
            return 1

    python_exe = Path(sys.executable).resolve().as_posix()
    cli_path = Path(__file__).resolve().as_posix()
    script = (
        "#!/bin/sh\n"
        f"{_HOOK_MARKER}\n"
        "set -e\n"
        f'"{python_exe}" "{cli_path}" check\n'
    )
    hook_file.write_text(script, encoding="utf-8", newline="\n")
    try:
        os.chmod(hook_file, 0o755)
    except OSError:
        pass
    print(f"[TARS] Installed pre-commit sentinel hook at {hook_file}")
    return 0


def cmd_export_audit(args: argparse.Namespace) -> int:
    """Exports a portable Decision-to-Code compliance audit bundle in JSON format."""
    from apps.api.audit_export import build_audit_bundle

    bundle = build_audit_bundle(
        scan_path=args.path,
        invariants_engine=_load_invariants_engine(),
        graph_engine=_load_graph(),
    )
    _emit_output(json.dumps(bundle, indent=2), args.output)
    return 0


def cmd_invariants(_args: argparse.Namespace) -> None:
    """Lists all active declarative invariants."""
    engine = _load_invariants_engine()
    invariants = engine.get_enriched_invariants()
    print(f"\n[TARS Active Invariants ({len(invariants)} Total)]")
    print("=" * 80)
    for inv in invariants:
        kind = "CUSTOM" if inv.get("custom") else "CORE"
        print(f"[{inv['id']}] ({kind}) {inv['name']} ({inv['category']}) - Severity: {inv['severity']}")
        print(f"  Rationale: {inv['rationale']}")
        if inv.get("adr_ref"):
            print(f"  ADR: {inv['adr_ref']}")
        print("-" * 80)


def cmd_decisions(_args: argparse.Namespace) -> None:
    """Lists historical decisions stored in graph store."""
    graph = _load_graph()
    decisions = graph.get_all_decisions()
    print(f"\n[TARS Graph Decisions ({len(decisions)} Total)]")
    print("=" * 80)
    for d in decisions:
        print(f"[{d['id']}] {d['title']} ({d['category']})")
        print(f"  Context: {d['context']}")
        print(f"  Chosen: {d['chosen_option']}")
        print("-" * 80)


def cmd_demo(_args: argparse.Namespace) -> None:
    """Demonstrates live interception of the 4 Killer Rules."""
    engine = _load_invariants_engine()
    print("\n" + "=" * 80)
    print("[*] TARS CORTEX: LIVE 4 KILLER RULES INTERCEPTION DEMO")
    print("Zero-Cloud Egress | Sub-50ms Tree-sitter C-AST Invariant Sentinel")
    print("=" * 80)

    samples = [
        (
            "[DEMO 1] Shopify/GitHub Outage Pattern (HTTP inside DB Transaction):",
            "services/billing.py",
            "with db.transaction():\n    user = db.query(User).get(uid)\n    res = requests.post('https://api.stripe.com/v1/charges', json={'amount': 5000})\n",
        ),
        (
            "[DEMO 2] CrowdStrike July 2024 Outage Pattern (Parameter Count Mismatch):",
            "kernel/driver.py",
            "def evaluate_security():\n    return interpret_content_channel(p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11, p12, p13, p14, p15, p16, p17, p18, p19, p20)\n",
        ),
        (
            "[DEMO 3] Knight Capital $440M Outage Pattern (Pruned Feature Flag Resuscitation):",
            "trade/engine.py",
            "if flag_store.is_enabled('POWER_PEG_ALGO'):\n    execute_high_frequency_orders()\n",
        ),
        (
            "[DEMO 4] Twitter/X Incident Pattern (Plaintext Password/Token Logging):",
            "auth/routes.py",
            "def login(user, password):\n    logger.info('User %s authenticated with password: %s', user.id, password)\n",
        ),
    ]
    for title, path, code in samples:
        print(f"\n{title}")
        t0 = time.perf_counter()
        v = engine.evaluate_code(path, code)
        ms = (time.perf_counter() - t0) * 1000
        if v:
            print(f"  [BLOCKED in {ms:.2f}ms] {v[0].rule_id}: {v[0].rule_name}")
            print(f"     Suggested Fix: {v[0].suggested_refactor}")
    print("\n" + "=" * 80)


def main() -> None:
    parser = argparse.ArgumentParser(description="TARS Cortex CLI")
    subparsers = parser.add_subparsers(dest="command")

    p_check = subparsers.add_parser("check", help="Check staged changes, a file, or a repository directory")
    p_check.add_argument("--file", "-f", help="Target file path to evaluate")
    p_check.add_argument("--path", "-p", help="Target directory or file path to scan cleanly")
    p_check.add_argument("--max-files", type=int, default=2000, help="Maximum source files to scan when using --path")
    p_check.add_argument("--format", choices=("text", "json", "sarif"), default="text", help="Output format")
    p_check.add_argument("--output", "-o", help="Write report to a file instead of stdout")

    p_hook = subparsers.add_parser("install-hook", help="Install TARS pre-commit check into a Git repository")
    p_hook.add_argument("--repo", default=".", help="Path to target Git repository (default: current directory)")
    p_hook.add_argument("--force", action="store_true", help="Overwrite an existing non-TARS pre-commit hook")

    p_audit = subparsers.add_parser("export-audit", help="Export Decisions, Invariants, Tasks & Reviews as JSON")
    p_audit.add_argument("--path", "-p", help="Optional codebase path to scan and embed into audit bundle")
    p_audit.add_argument("--output", "-o", help="Output JSON file path (defaults to stdout)")

    subparsers.add_parser("invariants", help="List all registered invariants")
    subparsers.add_parser("decisions", help="List all decisions in graph store")
    subparsers.add_parser("demo", help="Run live simulation of the 4 Killer Rules")

    args = parser.parse_args()
    if args.command == "check":
        sys.exit(cmd_check(args))
    elif args.command == "install-hook":
        sys.exit(cmd_install_hook(args))
    elif args.command == "export-audit":
        sys.exit(cmd_export_audit(args))
    elif args.command == "invariants":
        cmd_invariants(args)
    elif args.command == "decisions":
        cmd_decisions(args)
    elif args.command == "demo":
        cmd_demo(args)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
