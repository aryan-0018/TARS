import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '../layout/PageHeader';
import { Button } from '../primitives/Button';
import { StatusLabel } from '../primitives/StatusLabel';
import { SegmentedControl } from '../primitives/SegmentedControl';
import {
  InvariantCheckResult,
  TopologyResponse,
  PreCommitSimulationResponse,
  MadrResponse,
} from '../../types/contracts';
import { EmptyState } from '../primitives/EmptyState';
import {
  architectureApi,
  StagedRadarCheckResponse,
} from '../../services/architectureApi';
import {
  Cpu,
  RefreshCw,
  Wand2,
  RotateCcw,
  Shield,
  FileText,
  Code2,
  Download,
  Trash2,
} from 'lucide-react';
import { realtimeBus } from '../../services/realtime';

interface ArchitectureWorkspaceProps {
  activeFindingId: string | null;
  onSelectFinding: (ruleId: string) => void;
  onOpenCursorConfig?: () => void;
}

export const ArchitectureWorkspace: React.FC<ArchitectureWorkspaceProps> = ({
  activeFindingId,
  onSelectFinding,
  onOpenCursorConfig,
}) => {
  const [invariants, setInvariants] = useState<InvariantCheckResult[]>([]);
  const [selectedRule, setSelectedRule] = useState<InvariantCheckResult | null>(null);
  const [runningCheck, setRunningCheck] = useState(false);
  const [executionTime, setExecutionTime] = useState<number | null>(null);
  const [selectedGraphNode, setSelectedGraphNode] = useState<string>('routes');
  const [activeTab, setActiveTab] = useState<'diff' | 'madr' | 'tester'>('diff');
  const [checkError, setCheckError] = useState('');
  const [refactorApplied, setRefactorApplied] = useState(false);

  // Live Repository Radar State (Track 4)
  const [onlyBreaches, setOnlyBreaches] = useState(false);
  const [stagedRadar, setStagedRadar] = useState<StagedRadarCheckResponse | null>(null);
  const [scanningStaged, setScanningStaged] = useState(false);
  const [liveScan, setLiveScan] = useState<{
    target_dir: string;
    files_scanned: number;
    execution_time_ms: number;
    violation_count: number;
    violations: InvariantCheckResult[];
  } | null>(null);
  const [scanningCodebase, setScanningCodebase] = useState(false);
  const [scanTargetPath, setScanTargetPath] = useState('');

  // Dynamic Topology State
  const [topology, setTopology] = useState<TopologyResponse | null>(null);

  // Dynamic Living MADR State
  const [madrData, setMadrData] = useState<MadrResponse | null>(null);
  const [, setLoadingMadr] = useState(false);

  // Dynamic Pre-Commit Simulator State
  const [testScenario, setTestScenario] = useState<string>('INV-017');
  const [simData, setSimData] = useState<PreCommitSimulationResponse | null>(null);

  // Initial Data & Radar Load
  const loadInvariants = useCallback(async () => {
    try {
      const [invData, radarData] = await Promise.all([
        architectureApi.getInvariants(),
        architectureApi.checkStaged(),
      ]);
      setInvariants(invData);
      setStagedRadar(radarData);
      if (invData.length > 0) {
        const found =
          (activeFindingId && invData.find((inv) => inv.rule_id === activeFindingId)) ||
          invData[0];
        setSelectedRule(found);
      }
    } catch (e) {
      setCheckError('Unable to load rules. Retry when the gateway is available.');
    }
  }, [activeFindingId]);

  useEffect(() => {
    loadInvariants();
    const unsub = realtimeBus.subscribe((evt) => {
      if (evt.event === 'DECISION_MUTATION') {
        void loadInvariants();
      }
    });
    return unsub;
  }, [loadInvariants]);

  // Load Topology when selected rule or refactor state changes
  useEffect(() => {
    if (!selectedRule) return;
    architectureApi
      .getTopology(selectedRule.rule_id)
      .then((res) => {
        setTopology(res);
        if (selectedRule.rule_id === 'INV-017') setSelectedGraphNode('routes');
        else if (selectedRule.rule_id === 'INV-008' || selectedRule.rule_id === 'INV-004')
          setSelectedGraphNode('auth');
        else if (selectedRule.rule_id === 'INV-API01' || selectedRule.rule_id === 'INV-001')
          setSelectedGraphNode('gateway');
        else if (selectedRule.rule_id === 'INV-021') setSelectedGraphNode('webhook');
      })
      .catch((err) => console.error('Topology error:', err));
  }, [selectedRule?.rule_id, refactorApplied]);

  // Load MADR when tab or selected rule changes
  useEffect(() => {
    if (activeTab === 'madr' && selectedRule) {
      setLoadingMadr(true);
      architectureApi
        .getMadr(selectedRule.rule_id)
        .then((res) => setMadrData(res))
        .catch((err) => {
          console.error('MADR error:', err);
          setMadrData({
            rule_id: selectedRule.rule_id,
            rule_name: selectedRule.rule_name,
            file_name: `${selectedRule.rule_id.toLowerCase()}-adr.md`,
            path: `docs/adr/${selectedRule.adr_ref}`,
            content: '',
            problem_statement: selectedRule.rationale,
            decision_outcome: selectedRule.suggested_refactor,
          });
        })
        .finally(() => setLoadingMadr(false));
    }
  }, [activeTab, selectedRule?.rule_id]);

  // Load Simulator Logs when tab or scenario changes
  useEffect(() => {
    if (activeTab === 'tester') {
      architectureApi
        .simulatePreCommit(testScenario)
        .then((res) => setSimData(res))
        .catch((err) => console.error('Simulator error:', err));
    }
  }, [activeTab, testScenario]);

  const handleRunASTCheck = async () => {
    setCheckError("");
    setRunningCheck(true);
    try {
      const [res, radarRes] = await Promise.all([
        architectureApi.triggerASTCheck(),
        architectureApi.checkStaged(),
      ]);
      setExecutionTime(res.execution_time_ms);
      setInvariants(res.results);
      if (!selectedRule) setSelectedRule(res.results[0] || null);
      setStagedRadar(radarRes);
      if (selectedRule) {
        const updated = res.results.find((r) => r.rule_id === selectedRule.rule_id);
        if (updated) setSelectedRule(updated);
      }
    } catch {
      setCheckError('Rule check failed. Retry to refresh the last result.');
    } finally {
      setRunningCheck(false);
    }
  };

  const handleScanStaged = async () => {
    setCheckError("");
    setScanningStaged(true);
    try {
      const res = await architectureApi.checkStaged();
      setStagedRadar(res);
      setExecutionTime(res.inspection_latency_ms);
    } catch {
      setCheckError('Rule check failed. Retry to refresh the last result.');
    } finally {
      setScanningStaged(false);
    }
  };

  const handleScanCodebase = async () => {
    setCheckError('');
    setScanningCodebase(true);
    try {
      const trimmed = scanTargetPath.trim();
      const isExternal = /^([A-Za-z]:[\\/]|\/)/.test(trimmed);
      const res = await architectureApi.scanCodebase(trimmed || undefined, isExternal);
      setLiveScan(res);
      setExecutionTime(res.execution_time_ms);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Repository scan failed. Check the gateway and retry.');
    } finally {
      setScanningCodebase(false);
    }
  };

  const handleApplyRefactor = async () => {
    if (!selectedRule) return;
    setCheckError("");
    try {
      const res = await architectureApi.applyRefactor(selectedRule.rule_id);
      setRefactorApplied(true);
      if (res.invariants) {
        setInvariants(res.invariants);
        const updated = res.invariants.find((i) => i.rule_id === selectedRule.rule_id);
        if (updated) setSelectedRule(updated);
      }
      const radar = await architectureApi.checkStaged();
      setStagedRadar(radar);
    } catch {
      setCheckError('The example change could not be verified. Refresh before retrying.');
    }
  };

  const handleResetRefactors = async () => {
    setRefactorApplied(false);
    try {
      const res = await architectureApi.resetRefactors();
      if (res.invariants) {
        setInvariants(res.invariants);
        if (selectedRule) {
          const updated = res.invariants.find((i) => i.rule_id === selectedRule.rule_id);
          if (updated) setSelectedRule(updated);
        }
      }
      const radar = await architectureApi.checkStaged();
      setStagedRadar(radar);
    } catch {
      loadInvariants();
    }
  };

  const handleDeleteCustomRule = async (ruleId: string) => {
    setCheckError('');
    try {
      await architectureApi.deleteInvariant(ruleId);
      await loadInvariants();
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Could not remove custom rule.');
    }
  };

  if (!selectedRule) {
    return (
      <div className="space-y-6">
        <PageHeader

          title="Architecture"
          description="Explore rules and example changes. Use the CLI to check your repository."
          actions={
            <Button
              variant="primary"
              size="sm"
              loading={runningCheck}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleRunASTCheck}
            >
              Check examples
            </Button>
          }
        />
        {checkError && <p role="alert">{checkError}</p>}
        <EmptyState
          icon={<Cpu className="w-5 h-5 text-[#8E8E93]" />}
          title="No AST invariants loaded yet"
          description="Invariants enforce architectural rules at git pre-commit time. Run an AST check or verify .tars/invariants.yaml."
          actionLabel="Check examples"
          onAction={handleRunASTCheck}
        />
      </div>
    );
  }

  // Fallback nodes and edges referencing real repository files
  const graphNodes = topology?.nodes || [
    { id: 'gateway', name: 'FastAPI Gateway', layer: 'Entry', x: 40, y: 70, isBreached: false },
    { id: 'auth', name: 'Auth Session', layer: 'Core', x: 200, y: 30, isBreached: false },
    {
      id: 'routes',
      name: 'Core API Routes',
      layer: 'Core',
      x: 200,
      y: 130,
      isBreached: selectedRule.rule_id === 'INV-017' && selectedRule.is_breached,
    },
    { id: 'db', name: 'SQLite WAL Pool', layer: 'Data', x: 380, y: 70, isBreached: false },
    { id: 'webhook', name: 'Outbox Dispatcher', layer: 'Event', x: 380, y: 150, isBreached: false },
  ];

  const graphEdges = topology?.edges || [
    { source: 'gateway', target: 'auth', x1: 140, y1: 100, x2: 200, y2: 60, isBreached: false },
    {
      source: 'gateway',
      target: 'routes',
      x1: 140,
      y1: 100,
      x2: 200,
      y2: 160,
      isBreached: selectedRule.rule_id === 'INV-017' && selectedRule.is_breached,
    },
    { source: 'auth', target: 'db', x1: 300, y1: 60, x2: 380, y2: 100, isBreached: false },
    {
      source: 'routes',
      target: 'db',
      x1: 300,
      y1: 160,
      x2: 380,
      y2: 100,
      isBreached: selectedRule.rule_id === 'INV-017' && selectedRule.is_breached,
    },
    { source: 'routes', target: 'webhook', x1: 300, y1: 160, x2: 380, y2: 180, isBreached: false },
  ];

  const activeNodeDesc =
    topology?.descriptions?.[selectedGraphNode] ||
    (selectedGraphNode === 'routes' && selectedRule?.rule_id === 'INV-017' && selectedRule?.is_breached
      ? 'Outbound external HTTP call inside transaction boundary violates INV-017. Outbox pattern required.'
      : 'All ingress and egress edges adhere to Hexagonal layer isolation invariants.');

  return (
    <div className="space-y-5">
      <PageHeader

        title="Architecture"
        description="Explore rules and example changes. Use the CLI to check your repository."
        actions={
          <div className="flex items-center gap-2">
            {executionTime && (
              <span className="text-xs font-mono text-[#6E6E73] dark:text-[#8E8E93] bg-white dark:bg-[#1C1C1E] px-3 py-1.5 rounded-[10px] border border-black/[0.08] dark:border-white/[0.12] shadow-xs">
                AST Scan: <span className="text-black dark:text-white font-bold">{executionTime} ms</span>
              </span>
            )}
            {onOpenCursorConfig && (
              <Button
                variant="secondary"
                size="sm"
                icon={<Code2 className="w-3.5 h-3.5" />}
                onClick={onOpenCursorConfig}
              >
                Cursor setup
              </Button>
            )}
            <input
              type="text"
              aria-label="Repository or subfolder path"
              value={scanTargetPath}
              onChange={(e) => setScanTargetPath(e.target.value)}
              placeholder="Optional path (e.g. apps/api or C:\repo)"
              className="px-2.5 py-1 text-xs font-mono rounded-[8px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white w-48 sm:w-56"
            />
            <Button
              variant="secondary"
              size="sm"
              loading={scanningCodebase}
              icon={<Shield className="w-3.5 h-3.5" />}
              onClick={handleScanCodebase}
            >
              Scan codebase
            </Button>
            <a
              href="/api/core/audit/export?download=1"
              download="tars-audit-bundle.json"
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 h-8 rounded-[10px] border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.05] text-black dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.10]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export audit</span>
            </a>
            <Button
              variant="primary"
              size="sm"
              loading={runningCheck}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleRunASTCheck}
            >
              Check rules
            </Button>
          </div>
        }
      />

      {checkError && <p role="alert" className="text-red-600 text-sm">{checkError}</p>}
      <section className="rule-report" aria-label="Rule preview">
        <header>
          <div>
            <div className="plate-caption">Example code</div>
            <h2>{invariants.length} rules <span> / </span>{invariants.filter(r=>r.is_breached).length} {invariants.filter(r=>r.is_breached).length===1?'violation':'violations'}</h2>
          </div>
          <Button variant="secondary" size="sm" loading={scanningStaged}
            icon={<RefreshCw size={14}/>} onClick={handleScanStaged}>Refresh checks</Button>
        </header>
        <div className="rule-index" aria-label="Jump to a rule">
          {invariants.map(rule=>
            <button key={rule.rule_id} aria-pressed={rule.rule_id===selectedRule?.rule_id}
              data-failed={rule.is_breached} title={rule.rule_name}
              aria-label={rule.rule_id+' '+rule.rule_name+(rule.is_breached?', violation':', passing')}
              onClick={()=>{
                setOnlyBreaches(false);
                setSelectedRule(rule);
                onSelectFinding(rule.rule_id);
                requestAnimationFrame(()=>document.getElementById('rule-detail')?.focus());
              }}><span>{rule.rule_id}</span></button>)}
        </div>
        {stagedRadar?.breach_details.map(b=>
          <article key={b.rule_id+b.violating_file+b.line_number}>
            <code>{b.rule_id}</code>
            <div><strong>{b.rule_name}</strong><p>{b.rationale}</p></div>
            <code>{b.violating_file}:{b.line_number}</code>
          </article>)}
      </section>

      {liveScan && (
        <section className="rule-report" aria-label="Live codebase scan">
          <header>
            <div>
              <div className="plate-caption">Live codebase scan ({liveScan.target_dir})</div>
              <h2>{liveScan.files_scanned} files scanned <span> / </span>{liveScan.violation_count} {liveScan.violation_count === 1 ? 'finding' : 'findings'} ({liveScan.execution_time_ms} ms)</h2>
            </div>
          </header>
          {liveScan.violations.length === 0 ? (
            <p className="text-xs text-[var(--subtle)] px-1 py-2">All {liveScan.files_scanned} scanned files passed active Tree-sitter AST invariants.</p>
          ) : (
            liveScan.violations.slice(0, 12).map((v, idx) => (
              <article key={`${v.rule_id}-${v.violating_file}-${v.line_number}-${idx}`}>
                <code>{v.rule_id}</code>
                <div>
                  <strong>{v.rule_name}</strong>
                  <p>{v.observed_code || v.rationale}</p>
                </div>
                <code>{v.violating_file}:{v.line_number}</code>
              </article>
            ))
          )}
        </section>
      )}

      {/* Invariant Rules Ribbon */}
      {invariants.length === 0 || !selectedRule ? (
        <EmptyState
          icon={<Cpu className="w-5 h-5 text-[#8E8E93]" />}
          title="No architectural invariants configured yet"
          description="Add a rule to .tars/invariants.yaml and check your repository again."
          actionLabel="Scan Repository"
          onAction={handleRunASTCheck}
        />
      ) : (
        <>
          <div className="rule-list-tools">
            <button aria-pressed={!onlyBreaches} onClick={()=>setOnlyBreaches(false)}>All rules</button>
            <button aria-pressed={onlyBreaches} onClick={()=>setOnlyBreaches(true)}>Violations</button>
            {stagedRadar && <small>Preview · {stagedRadar.inspection_latency_ms} ms</small>}
          </div>
          <div className="rules">
            {onlyBreaches && !invariants.some(r=>r.is_breached) && <p role="status">No violations in this example.</p>}
            {invariants.filter(r=>!onlyBreaches||r.is_breached).map(inv=>(
              <button key={inv.rule_id} aria-pressed={selectedRule.rule_id===inv.rule_id}
                onClick={()=>{setSelectedRule(inv);onSelectFinding(inv.rule_id);document.getElementById("rule-detail")?.focus()}}>
                <code>{inv.rule_id}</code>
                <span>{inv.rule_name}</span>
                <small title={inv.violating_file}>{inv.violating_file}{inv.line_number ? ' ('+inv.line_number+')' : ''}</small>
                <em data-failed={inv.is_breached}>{inv.is_breached?'Violation':'Passing'}</em>
              </button>
            ))}
          </div>
          <div id="rule-detail" tabIndex={-1} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pb-8">
            {/* Left Column: AST Finding Detail & Code Diff View (7 cols) */}
            <div className="lg:col-span-7 space-y-4">
              <div className="architecture-record rounded-[20px] border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] p-6 space-y-5 shadow-sm">
                {/* View Switcher: Code Diff vs Living MADR vs Git Pre-Commit Simulator */}
                <div className="flex flex-wrap gap-2 items-center justify-between border-b border-black/[0.08] dark:border-white/[0.08] pb-3">
                  <SegmentedControl
                    size="sm"
                    options={[
                      { value: 'diff', label: 'Code' },
                      { value: 'madr', label: 'Decision' },
                      { value: 'tester', label: 'Pre-commit' },
                    ]}
                    value={activeTab}
                    onChange={(v) => setActiveTab(v as any)}
                  />

                  <div className="flex items-center gap-2">
                    {selectedRule.is_breached ? (
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<Wand2 className="w-3.5 h-3.5" />}
                        onClick={handleApplyRefactor}
                      >
                        Preview suggested change
                      </Button>
                    ) : refactorApplied ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<RotateCcw className="w-3.5 h-3.5" />}
                        onClick={handleResetRefactors}
                      >
                        Reset Baseline
                      </Button>
                    ) : null}
                    {selectedRule.custom && (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<Trash2 className="w-3.5 h-3.5 text-[#FF3B30]" />}
                        onClick={() => handleDeleteCustomRule(selectedRule.rule_id)}
                        className="text-[#FF3B30]"
                      >
                        Delete rule
                      </Button>
                    )}
                  </div>
                </div>

                {/* TAB 1: CODE DIFF VIEW */}
                {activeTab === 'diff' && (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-black dark:text-white">
                            {selectedRule.rule_id}
                          </span>
                          <StatusLabel
                            size="sm"
                            status={selectedRule.is_breached ? 'critical' : 'success'}
                            label={selectedRule.is_breached ? 'EXAMPLE VIOLATION' : 'PASSING'}
                          />
                          {selectedRule.custom && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#0071E3]/[0.12] text-[#0071E3] dark:text-[#0A84FF] font-semibold">
                              CUSTOM RULE
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-bold tracking-tight text-black dark:text-white mt-1">
                          {selectedRule.rule_name}
                        </h3>
                      </div>
                      <span className="text-[11px] font-mono text-[#8E8E93] bg-black/[0.05] dark:bg-white/[0.08] px-2 py-0.5 rounded">
                        pre-push sentinel
                      </span>
                    </div>

                    {/* Syntax Highlighted Code Diff Container */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap gap-2 items-center justify-between text-xs text-[#6E6E73] dark:text-[#8E8E93]">
                        <span className="font-mono font-medium">
                          {selectedRule.violating_file}
                          {selectedRule.line_number && selectedRule.line_number > 0
                            ? `:${selectedRule.line_number}`
                            : ''}
                        </span>
                        <span className="text-[11px] text-[#8E8E93] font-mono">Code example</span>
                      </div>

                      <div tabIndex={0} role="region" aria-label="Code changes" className="rounded-[14px] border border-black/[0.12] dark:border-white/[0.14] bg-[#121214] text-neutral-200 p-4 font-mono text-xs overflow-x-auto leading-relaxed select-text shadow-inner">
                        {selectedRule.observed_code ? (
                          <pre className="space-y-1 min-w-max">
                            {selectedRule.observed_code.split('\n').map((line, i) => {
                              const isViolatingLine =
                                selectedRule.is_breached &&
                                (line.toLowerCase().includes('breach') ||
                                  line.toLowerCase().includes('fail') ||
                                  line.includes('httpx.post') ||
                                  line.includes('requests.post') ||
                                  line.includes('stripe_client') ||
                                  line.includes('handler(payload)') ||
                                  line.includes('legacy_cloud_s3_sync') ||
                                  line.includes('logger.info'));
                              return (
                                <div
                                  key={i}
                                  className={`flex items-start gap-3 px-2 py-0.5 rounded ${
                                    isViolatingLine
                                      ? 'bg-[#FF3B30]/[0.15] text-[#FF453A] border-l-2 border-[#FF3B30] font-semibold'
                                      : line.includes('REFACTORED')
                                      ? 'bg-[#0071E3]/[0.15] text-[#0A84FF] border-l-2 border-[#0071E3]'
                                      : 'text-neutral-400'
                                  }`}
                                >
                                  <span className="text-neutral-400 select-none w-5 text-right shrink-0">
                                    {Math.max(1, (selectedRule.line_number || 1) - 2 + i)}
                                  </span>
                                  <span>{line}</span>
                                </div>
                              );
                            })}
                          </pre>
                        ) : (
                          <div className="text-neutral-500">Clean code AST. No syntax invariant violation.</div>
                        )}
                      </div>
                    </div>

                    {/* Rationale & Suggested Refactor */}
                    <div className="space-y-3">
                      <div className="text-xs font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider">
                        Why this rule matters
                      </div>
                      <p className="text-xs sm:text-sm text-[#1D1D1F] dark:text-[#EBEBF5] leading-relaxed font-sans">
                        {selectedRule.rationale}
                      </p>

                      <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 space-y-1.5 border-l-4 border-l-[#0071E3] dark:border-l-[#0A84FF]">
                        <div className="text-xs font-bold text-black dark:text-white uppercase tracking-wider">
                          Suggested change
                        </div>
                        <p className="text-xs sm:text-sm text-black dark:text-white leading-relaxed font-medium">
                          {selectedRule.suggested_refactor}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: LIVING MADR VIEWER */}
                {activeTab === 'madr' && (
                  <div className="space-y-4 text-xs font-sans select-text">
                    <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 space-y-2">
                      <div className="text-xs font-mono font-bold text-[#0071E3] dark:text-[#0A84FF]">
                        docs/adr/{selectedRule.adr_ref || `${selectedRule.rule_id.toLowerCase()}-adr.md`}
                      </div>
                      <h4 className="text-sm font-bold text-black dark:text-white">
                        MADR: {selectedRule.rule_name}
                      </h4>
                      <div className="text-[#8E8E93] font-mono text-[11px]">
                        Status: Living • Generated by Local SLM • Invariant: {selectedRule.rule_id}
                      </div>
                    </div>

                    <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] space-y-3 leading-relaxed">
                      <h5 className="font-bold text-black dark:text-white uppercase tracking-wider text-[11px]">
                        1. Context & Problem Statement
                      </h5>
                      <p className="text-[#3C3C43] dark:text-[#EBEBF5]">
                        {madrData?.problem_statement || selectedRule.rationale}
                      </p>

                      <h5 className="font-bold text-black dark:text-white uppercase tracking-wider text-[11px] pt-2">
                        2. Decision Outcome
                      </h5>
                      <p className="text-[#3C3C43] dark:text-[#EBEBF5]">
                        {madrData?.decision_outcome || selectedRule.suggested_refactor}
                      </p>

                      <h5 className="font-bold text-black dark:text-white uppercase tracking-wider text-[11px] pt-2">
                        3. Target Scope & File Pattern
                      </h5>
                      <p className="text-[#3C3C43] dark:text-[#EBEBF5] font-mono">
                        {selectedRule.violating_file}
                        {selectedRule.target_files && selectedRule.target_files.length > 0
                          ? ` (${selectedRule.target_files.join(', ')})`
                          : ''}
                      </p>
                    </div>
                  </div>
                )}

                {/* TAB 3: PRE-COMMIT GIT DIFF TESTER */}
                {activeTab === 'tester' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2 items-center justify-between">
                      <span className="text-xs font-semibold text-black dark:text-white">
                        Simulate Staged Diff Inspection:
                      </span>
                      <div className="flex gap-1.5 text-xs flex-wrap">
                        {['INV-017', 'INV-021', 'INV-014', 'INV-008', 'CLEAN'].map((rule) => (
                          <button
                            key={rule}
                            onClick={() => setTestScenario(rule)}
                            className={`px-2.5 py-1 rounded-[8px] text-xs font-mono transition-all ${
                              testScenario === rule
                                ? 'bg-black text-white dark:bg-white dark:text-black font-bold shadow-xs'
                                : 'text-[#6E6E73] dark:text-[#8E8E93] hover:text-black dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                            }`}
                          >
                            {rule}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div tabIndex={0} role="region" aria-label="Check output" className="rounded-[14px] bg-black text-[#0A84FF] font-mono text-xs p-4 space-y-1.5 select-text overflow-x-auto border border-black/[0.12] dark:border-white/[0.12]">
                      <div className="text-neutral-500 font-bold">
                        $ {simData?.git_command || `git commit -m "feat: check ${testScenario}"`}
                      </div>
                      {(simData?.terminal_logs || []).map((log, i) => (
                        <div
                          key={i}
                          className={
                            log.includes('BREACH') || log.includes('ERROR')
                              ? 'text-[#FF453A] font-bold'
                              : log.includes('PASS')
                              ? 'text-[#30D158] font-bold'
                              : log.includes('Violating')
                              ? 'text-[#FF9F0A]'
                              : 'text-[#0A84FF]'
                          }
                        >
                          {log}
                        </div>
                      ))}
                      <div className="text-neutral-400 pt-1 text-[11px]">
                        {simData?.execution_time_ms != null ? `Simulation completed in ${simData.execution_time_ms} ms` : 'Example simulation'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Dynamic System Topology & Call Graph (5 cols) */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-[20px] border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] p-5 space-y-4 shadow-sm">
                <div className="flex flex-wrap gap-2 items-center justify-between border-b border-black/[0.08] dark:border-white/[0.08] pb-3">
                  <div>
                    <h4 className="text-xs font-bold text-black dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                      <Cpu className="w-4 h-4 text-black dark:text-white" />
                      <span>Call graph</span>
                    </h4>
                    <p className="text-[11px] text-[#8E8E93]">
                      Related symbols
                    </p>
                  </div>
                </div>

                {/* 2D Call Graph Canvas */}
                <div className="rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-[#F5F5F7] dark:bg-[#2C2C2E]/40 h-72 flex items-center justify-center p-2 relative overflow-hidden">
                  <svg className="w-full h-full" viewBox="0 0 500 240">
                    {/* Dynamic Edges */}
                    {graphEdges.map((edge, idx) => (
                      <line
                        key={idx}
                        x1={edge.x1}
                        y1={edge.y1}
                        x2={edge.x2}
                        y2={edge.y2}
                        stroke={edge.isBreached ? '#FF453A' : 'rgba(142, 142, 147, 0.4)'}
                        strokeWidth={edge.isBreached ? '2' : '1.5'}
                        strokeDasharray={edge.isBreached ? '3 3' : 'none'}
                      />
                    ))}

                    {/* Dynamic Nodes */}
                    {graphNodes.map((gn) => {
                      const isSelected = selectedGraphNode === gn.id;
                      return (
                        <g
                          key={gn.id} role="button" tabIndex={0} aria-label={gn.name} aria-pressed={isSelected}
                          onKeyDown={event=>{
                            if(event.key==='Enter'||event.key===' '){event.preventDefault();setSelectedGraphNode(gn.id)}
                          }}
                          transform={`translate(${gn.x}, ${gn.y})`}
                          onClick={() => setSelectedGraphNode(gn.id)}
                          className="cursor-pointer"
                        >
                          <rect
                            width="110"
                            height="50"
                            rx="4"
                            fill="var(--paper)"
                            className="text-white dark:text-[#2C2C2E]"
                            stroke={
                              gn.isBreached
                                ? 'var(--spot)'
                                : isSelected
                                ? 'var(--ink)'
                                : 'rgba(142, 142, 147, 0.3)'
                            }
                            strokeWidth={gn.isBreached || isSelected ? '2' : '1'}
                          />
                          <text x="8" y="16" fill="var(--subtle)" fontSize="10" fontWeight="bold">
                            {gn.layer}
                          </text>
                          <text
                            x="8"
                            y="32"
                            fill="currentColor"
                            className="text-black dark:text-white"
                            fontSize="11"
                            fontWeight="bold"
                          >
                            {gn.name.length > 14 ? gn.name.slice(0, 14) + '..' : gn.name}
                          </text>
                          {gn.isBreached && (
                            <circle cx="98" cy="14" r="3.5" fill="#FF453A" />
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Graph Node Inspector (Dynamic) */}
                <div className="p-3.5 rounded-[12px] border border-black/[0.08] dark:border-white/[0.10] bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 text-xs space-y-1">
                  <div className="flex flex-wrap gap-2 items-center justify-between">
                    <span className="font-semibold text-black dark:text-white">
                      Selected Node: {graphNodes.find((n) => n.id === selectedGraphNode)?.name || selectedGraphNode}
                    </span>
                    {graphNodes.find((n) => n.id === selectedGraphNode)?.isBreached && (
                      <span className="text-[10px] text-[#C0392B] dark:text-[#FF453A] font-bold uppercase font-mono">
                        Breach Detected
                      </span>
                    )}
                  </div>
                  <p className="text-[#6E6E73] dark:text-[#8E8E93] text-[11px] leading-relaxed">
                    {activeNodeDesc}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
