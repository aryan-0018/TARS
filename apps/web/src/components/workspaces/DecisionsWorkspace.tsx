import React, { useState, useEffect, useMemo } from 'react';
import { getDecisionPredecessors, indexDecisionReplacements } from '../../state/decisionReplacements';
import { PageHeader } from '../layout/PageHeader';
import { Button } from '../primitives/Button';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { Drawer } from '../primitives/Drawer';
import { Dialog } from '../primitives/Dialog';
import { InlineNotice } from '../primitives/InlineNotice';
import { StatusLabel } from '../primitives/StatusLabel';
import { EmptyState } from '../primitives/EmptyState';
import {
  DecisionItem,
  ContradictionCheckResponse,
  SimulationScenarioResponse,
  StrategicRecommendation,
  ActionItemDTO,
} from '../../types/contracts';
import { decisionsApi } from '../../services/decisionsApi';
import { realtimeBus } from '../../services/realtime';
import {
  Scale,
  Play,
  Plus,
  CheckCircle2,
  TrendingDown,
  TrendingUp,
  GitCommit,
  Trash2,
  Archive,
  Edit3,
  Search,
  DollarSign,
  AlertOctagon,
  Sparkles,
  Zap,
  ChevronDown,
  ChevronUp,
  X,
  RefreshCw,
  Compass,
  FilePlus2,
  ArrowRight,
  ExternalLink,
  Shield,
} from 'lucide-react';
import type { DecisionDraft } from '../../state/useNavigationStore';

interface DecisionsWorkspaceProps {
  activeDecisionId: string | null;
  onSelectDecision: (id: string) => void;
  companyName?: string;
  actionItems: ActionItemDTO[];
  onAddFollowUp: (decision: { id: string; title: string }) => void;
  onOpenFollowUp: (id: string) => void;
  decisionDraft?: DecisionDraft | null;
  onClearDecisionDraft?: () => void;
  onNavigateSource?: (sourceType: string, sourceId: string, offset?: string, excerpt?: string) => void;
}

type FilterTab = string;
type DensityMode = 'comfortable' | 'compact';

export const DecisionsWorkspace: React.FC<DecisionsWorkspaceProps> = ({
  activeDecisionId,
  onSelectDecision,
  companyName,
  actionItems,
  onAddFollowUp,
  onOpenFollowUp,
  decisionDraft,
  onClearDecisionDraft,
  onNavigateSource,
}) => {
  const [decisions, setDecisions] = useState<DecisionItem[]>([]);
  const [picked, setSelectedDecision] = useState<DecisionItem | null>(null);
  const [sensitivity, setSensitivity] = useState<'STRICT' | 'BALANCED' | 'RELAXED'>('BALANCED');
  const [terms,setTerms] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('ALL');
  const [density, setDensity] = useState<DensityMode>('comfortable');

  // Contradiction Check State
  const [testProposal, setTestProposal] = useState('');
  const [contradictionResult, setContradictionResult] = useState<ContradictionCheckResponse | null>(null);
  const [checkingContradiction, setCheckingContradiction] = useState(false);

  // Simulation drawer state
  const [simulationOpen, setSimulationOpen] = useState(false);
  const [simScenarioPrompt, setSimScenarioPrompt] = useState('');
  const [simBurnDelta, setSimBurnDelta] = useState(0);
  const [simTimelineShift, setSimTimelineShift] = useState(0);
  const [simDevsReallocated, setSimDevsReallocated] = useState(0);
  const [simResult, setSimResult] = useState<SimulationScenarioResponse | null>(null);
  const [simulating, setSimulating] = useState(false);

  // Record Decision Dialog State
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<'STRATEGY' | 'ENGINEERING' | 'SECURITY' | 'PRODUCT'>('STRATEGY');
  const [newContext, setNewContext] = useState('');
  const [newChoice, setNewChoice] = useState('');
  const [newSource, setNewSource] = useState<{
    source_type?: string;
    source_id?: string;
    source_offset?: string;
    source_excerpt?: string;
  } | null>(null);

  useEffect(() => {
    if (!decisionDraft) return;
    setNewTitle(decisionDraft.title || '');
    setNewCategory(decisionDraft.category || 'STRATEGY');
    setNewContext(decisionDraft.context || '');
    setNewChoice(decisionDraft.chosen_option || '');
    setNewSource(
      decisionDraft.source_id || decisionDraft.source_excerpt
        ? {
            source_type: decisionDraft.source_type,
            source_id: decisionDraft.source_id,
            source_offset: decisionDraft.source_offset,
            source_excerpt: decisionDraft.source_excerpt,
          }
        : null
    );
    setRecordDialogOpen(true);
    onClearDecisionDraft?.();
  }, [decisionDraft, onClearDecisionDraft]);

  // Edit Decision Dialog State
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editContext, setEditContext] = useState('');
  const [editChoice, setEditChoice] = useState('');
  const [editStatus, setEditStatus] = useState<string>('ACTIVE');

  // Supersede & Purge Dialog States
  const [supersedeDialogOpen, setSupersedeDialogOpen] = useState(false);
  const [supersededByVal, setSupersededByVal] = useState('');
  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false);

  // Enforce as Code Rule Dialog State
  const [enforceDialogOpen, setEnforceDialogOpen] = useState(false);
  const [enforcePattern, setEnforcePattern] = useState('');
  const [enforceTargetGlobs, setEnforceTargetGlobs] = useState('**/*.py, **/*.ts, **/*.tsx');
  const [enforceSeverity, setEnforceSeverity] = useState<'HIGH' | 'CRITICAL' | 'MEDIUM'>('HIGH');
  const [enforcingRule, setEnforcingRule] = useState(false);
  const [enforceError, setEnforceError] = useState('');
  const [enforceNotice, setEnforceNotice] = useState('');

  // Active tenant / company resolution
  const effectiveCompanyName = useMemo(() => {
    if (companyName && companyName.trim()) return companyName.trim();
    try {
      const stored = localStorage.getItem('tars_current_user_profile');
      if (stored) {
        const prof = JSON.parse(stored);
        if (prof?.company_name) return prof.company_name;
      }
    } catch {
      // ignore
    }
    return '';
  }, [companyName]);

  // Strategy suggestions State
  const [recommendations, setRecommendations] = useState<StrategicRecommendation[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [generatingRecs, setGeneratingRecs] = useState(false);
  const [radarExpanded, setRadarExpanded] = useState(true);
  const [recFilterTab, setRecFilterTab] = useState<string>('ALL');
  const [radarNotice, setRadarNotice] = useState<string | null>(null);
  const [selectedRec, setSelectedRec] = useState<StrategicRecommendation | null>(null);
  const [lastPulseTime, setLastPulseTime] = useState<Date | null>(new Date());

  const fetchRecommendations = async () => {
    setLoadingRecs(true);
    try {
      const data = await decisionsApi.getRecommendations(effectiveCompanyName);
      setRecommendations(data);
    } catch (err) {
      console.warn('Failed to load recommendations:', err);
    } finally {
      setLoadingRecs(false);
    }
  };

  const handleGenerateRecommendations = async () => {
    setGeneratingRecs(true);
    setRadarNotice(null);
    try {
      setRadarExpanded(true);
      const data = await decisionsApi.generateRecommendations(effectiveCompanyName);
      setRecommendations(data);
      setLastPulseTime(new Date());
      if (data.length > 0) {
        setRadarNotice(`Suggestions updated for ${effectiveCompanyName || 'company'}.`);
      } else {
        setRadarNotice(`No recommendations available yet for ${effectiveCompanyName || 'this company'}. Try adding a document or a decision first.`);
      }
      setTimeout(() => setRadarNotice(null), 6000);
    } catch (err) {
      setRadarNotice('Unable to refresh suggestions. Check the local gateway and retry.');
    } finally {
      setGeneratingRecs(false);
    }
  };

  const handleDismissRec = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setRecommendations((prev) => prev.filter((r) => r.id !== id));
    await decisionsApi.dismissRecommendation(id);
  };

  const handlePromoteToDecision = (rec: StrategicRecommendation) => {
    setNewTitle(rec.title);
    let cat: 'STRATEGY' | 'ENGINEERING' | 'SECURITY' | 'PRODUCT' = 'STRATEGY';
    if (rec.category === 'ARCHITECTURE' || rec.category === 'ENGINEERING') cat = 'ENGINEERING';
    else if (rec.category === 'SECURITY') cat = 'SECURITY';
    else if (rec.category === 'VELOCITY' || rec.category === 'PRODUCT') cat = 'PRODUCT';
    setNewCategory(cat);

    const contextContent = `${rec.rationale}\n\nEstimated Impact: ${rec.estimated_impact}\nSupporting Citations: ${(rec.supporting_citations || []).join(', ')}`;
    setNewContext(contextContent);
    setNewChoice((rec.actionable_steps || []).join('\n'));
    setRecordDialogOpen(true);
  };

  const handleSimulateRec = (rec: StrategicRecommendation) => {
    setSimScenarioPrompt(rec.sim_prompt || `What if we implement: ${rec.title}?`);
    setSimBurnDelta(Math.max(-50000,Math.min(50000,Math.round((rec.sim_burn_delta ?? -5000)/1000)*1000)));
    setSimTimelineShift(Math.max(0,Math.min(90,Math.round(rec.sim_timeline_shift ?? 14))));
    setSimulationOpen(true);
  };

  const fetchDecisions = async () => {
    const data = await decisionsApi.getDecisions();
    setDecisions(data);
    if (data.length > 0) {
      const found = data.find((d) => d.id === activeDecisionId) || data[0];
      setSelectedDecision(found);
    } else {
      setSelectedDecision(null);
    }
  };

  useEffect(() => {
    fetchDecisions();
    fetchRecommendations();

    // Autonomous background sync heartbeat (every 60s)
    const interval = setInterval(() => {
      fetchRecommendations();
    }, 60000);

    const unsub = realtimeBus.subscribe((evt) => {
      if (evt.event === 'DECISION_MUTATION') {
        fetchDecisions();
        fetchRecommendations();
      } else if (evt.event === 'STRATEGIC_RADAR_UPDATED') {
        const targetComp = evt.data?.company_name;
        if (!targetComp || !effectiveCompanyName || targetComp.toLowerCase() === effectiveCompanyName.toLowerCase()) {
          fetchRecommendations();
          setLastPulseTime(new Date());
          const theme = evt.data?.focus_theme ? ` (${evt.data.focus_theme})` : '';
          setRadarNotice(`Autonomous Radar Pulse: Fresh vectors synthesized${theme}`);
          setTimeout(() => setRadarNotice(null), 7000);
        }
      }
    });

    return () => {
      clearInterval(interval);
      unsub();
    };
  }, [effectiveCompanyName]);

  useEffect(() => {
    if (!activeDecisionId || decisions.length === 0) return;
    const found = decisions.find((d) => d.id === activeDecisionId);
    if (found) setSelectedDecision(found);
  }, [activeDecisionId, decisions]);

  const [checkError, setCheckError] = useState('');
  const [simulationError, setSimulationError] = useState('');
  const checkId = React.useRef(0);
  const runContradictionCheck = async (proposal = testProposal) => {
    if (!proposal.trim()) return;
    const id = ++checkId.current;
    setCheckError('');
    setContradictionResult(null);
    setCheckingContradiction(true);
    try {
      const res = await decisionsApi.checkContradiction(proposal, 'ALL', sensitivity);
      if (checkId.current === id) setContradictionResult(res);
    } catch {
      if (checkId.current === id) setCheckError('Conflict check failed. Check the gateway and retry.');
    } finally {
      if (checkId.current === id) setCheckingContradiction(false);
    }
  };

  useEffect(() => {
    if (testProposal.trim()) {
      runContradictionCheck();
    }
  }, [sensitivity]);

  const simulationVersion = React.useRef(0);
  useEffect(()=>{
    simulationVersion.current++;
    setSimResult(null);setSimulationError('');setSimulating(false);
  },[simScenarioPrompt,simBurnDelta,simTimelineShift,simDevsReallocated]);
  const handleRunSimulation = async () => {
    const version=++simulationVersion.current;
    setSimulationError("");
    setSimulating(true);
    try {
      const res = await decisionsApi.simulateScenario({
        scenario_prompt: simScenarioPrompt,
        burn_delta_monthly: simBurnDelta,
        timeline_shift_days: simTimelineShift,
        devs_reallocated: simDevsReallocated,
      });
      if(version===simulationVersion.current)setSimResult(res);
    } catch {
      if(version!==simulationVersion.current)return;
      setSimResult(null);
      setSimulationError("Simulation failed. Check the gateway and retry.");
    } finally {
      if(version===simulationVersion.current)setSimulating(false);
    }
  };

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  useEffect(() => setSaveError(''), [recordDialogOpen, editDialogOpen, supersedeDialogOpen, purgeDialogOpen]);
  const runMutation = async (operation: () => Promise<void>) => {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await operation();
    } catch {
      setSaveError('Unable to confirm this change. Check the connection and retry.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDecision = async () => {
    if (!newTitle.trim() || !newChoice.trim()) return;
    const created = await decisionsApi.createDecision({
      title: newTitle,
      category: newCategory,
      context: newContext,
      chosen_option: newChoice,
      clearance: 'ALL_TEAM',
      ...(newSource || {}),
    });
    setDecisions((prev) => [created, ...prev.filter(d => d.id !== created.id)]);
    clearFilters();
    setSelectedDecision(created);
    onSelectDecision(created.id);
    setRecordDialogOpen(false);
    setNewTitle('');
    setNewContext('');
    setNewChoice('');
    setNewSource(null);
  };

  const handleOpenEdit = (dec: DecisionItem) => {
    setEditTitle(dec.title);
    setEditContext(dec.context || '');
    setEditChoice(dec.chosen_option || '');
    setEditStatus(dec.lifecycle_status || 'ACTIVE');
    setEditDialogOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!selectedDecision) return;
    const patched = await decisionsApi.patchDecision(selectedDecision.id, {
      title: editTitle,
      context: editContext,
      chosen_option: editChoice,
      lifecycle_status: editStatus,
    });
    setDecisions((prev) => prev.map((d) => (d.id === patched.id ? patched : d)));
    setSelectedDecision(patched);
    setEditDialogOpen(false);
  };

  const handleSoftSupersede = async () => {
    if (!selectedDecision) return;
    await decisionsApi.deleteDecision(selectedDecision.id, false, supersededByVal || undefined);
    setSupersedeDialogOpen(false);
    setSupersededByVal('');
    await fetchDecisions();
  };

  const handleHardPurge = async () => {
    if (!selectedDecision) return;
    await decisionsApi.deleteDecision(selectedDecision.id, true);
    setPurgeDialogOpen(false);
    await fetchDecisions();
  };

  const handleRatifyFromSimulation = () => {
    if (!simResult?.pre_populated_adr) return;
    const adr = simResult.pre_populated_adr;
    setNewTitle(adr.title);
    setNewCategory((adr.category as any) || 'STRATEGY');
    setNewContext(adr.context);
    setNewChoice(adr.chosen_option);
    setSimulationOpen(false);
    setRecordDialogOpen(true);
  };

  const categoryColors: Record<string, string> = {
    STRATEGY: 'bg-[#0071E3]/[0.10] text-[#0071E3] dark:bg-[#0A84FF]/[0.12] dark:text-[#0A84FF]',
    ENGINEERING: 'bg-black/[0.06] dark:bg-white/[0.08] text-black dark:text-white',
    SECURITY: 'bg-[#FF3B30]/[0.08] text-[#C0392B] dark:bg-[#FF453A]/[0.10] dark:text-[#FF453A]',
    PRODUCT: 'bg-[#FF9500]/[0.10] text-[#B25000] dark:bg-[#FF9F0A]/[0.12] dark:text-[#FF9F0A]',
  };

  const filteredDecisions = useMemo(() => {
    const words=terms.trim().toLowerCase().split(/\s+/);
    return decisions.filter(d=>{
      const status=(d.lifecycle_status || 'ACTIVE').toUpperCase();
      if(filterTab!=='ALL' && status!==filterTab && d.category!==filterTab) return false;
      const text=[d.id,d.title,d.category,d.context,d.chosen_option,...(d.drivers||[])].join(' ').toLowerCase();
      return words.every(word=>text.includes(word));
    });
  }, [decisions,filterTab,terms]);
  const selectedDecision=filteredDecisions.find(d=>d.id===picked?.id) || filteredDecisions[0];
  const followUps = selectedDecision ? actionItems.filter(item =>
    item.source_type === 'DECISION' && item.source_id === selectedDecision.id,
  ) : [];
  const predecessorIndex = useMemo(() => indexDecisionReplacements(decisions), [decisions]);
  const predecessors = selectedDecision ? getDecisionPredecessors(selectedDecision.id, predecessorIndex) : new Map<string, DecisionItem>();
  const earlierWork = actionItems.filter(task => task.source_type === 'DECISION' && task.status !== 'DONE'
    && predecessors.has(task.source_id));
  const clearFilters=()=>{setTerms('');setFilterTab('ALL')};
  const replacementId = selectedDecision?.superseded_by;
  const replacement = replacementId && replacementId !== selectedDecision?.id
    ? decisions.find(decision => decision.id === replacementId)
    : undefined;
  const openReplacement = () => {
    if (!replacement) return;
    clearFilters();
    setSelectedDecision(replacement);
    onSelectDecision(replacement.id);
    requestAnimationFrame(() => document.getElementById('decision-record-title')?.focus());
  };


  const recCategoryBadges: Record<string, { bg: string; text: string; border: string }> = {
    REVENUE: {
      bg: 'bg-[#0071E3]/[0.08] dark:bg-[#0A84FF]/[0.12]',
      text: 'text-[#0071E3] dark:text-[#0A84FF]',
      border: 'border-[#0071E3]/20 dark:border-[#0A84FF]/25',
    },
    RUNWAY: {
      bg: 'bg-emerald-500/[0.08] dark:bg-emerald-500/[0.12]',
      text: 'text-emerald-600 dark:text-emerald-400',
      border: 'border-emerald-500/20 dark:border-emerald-500/25',
    },
    VELOCITY: {
      bg: 'bg-purple-500/[0.08] dark:bg-purple-500/[0.12]',
      text: 'text-purple-600 dark:text-purple-400',
      border: 'border-purple-500/20 dark:border-purple-500/25',
    },
    ARCHITECTURE: {
      bg: 'bg-amber-500/[0.08] dark:bg-amber-500/[0.12]',
      text: 'text-amber-600 dark:text-amber-400',
      border: 'border-amber-500/20 dark:border-amber-500/25',
    },
    SECURITY: {
      bg: 'bg-rose-500/[0.08] dark:bg-rose-500/[0.12]',
      text: 'text-rose-600 dark:text-rose-400',
      border: 'border-rose-500/20 dark:border-rose-500/25',
    },
    STRATEGY: {
      bg: 'bg-sky-500/[0.08] dark:bg-sky-500/[0.12]',
      text: 'text-sky-600 dark:text-sky-400',
      border: 'border-sky-500/20 dark:border-sky-500/25',
    },
  };

  const filteredRecommendations = useMemo(() => {
    return recommendations.filter((r) => {
      if (recFilterTab === 'ALL') return true;
      return (r.category || '').toUpperCase() === recFilterTab;
    });
  }, [recommendations, recFilterTab]);

  return (
    <div className="space-y-5 pb-4">
      <PageHeader

        title="Decisions"
        description="Review the choices your team made and the reasons behind them."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={<Play className="w-3.5 h-3.5" />}
              onClick={() => setSimulationOpen(true)}
            >
              What-If Simulation
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => setRecordDialogOpen(true)}
            >
              Record Decision
            </Button>
          </div>
        }
      />

      <div className="ledger-tools">
        <details><summary>Strategy suggestions</summary>

      <div className="rounded-[20px] border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] shadow-sm overflow-hidden transition-all">
        {/* Radar Header */}
        <div className="p-4 sm:p-5 border-b border-black/[0.05] dark:border-white/[0.05] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#0071E3]/20 via-[#0A84FF]/20 to-purple-500/20 text-[#0071E3] dark:text-[#0A84FF] flex items-center justify-center shrink-0 border border-[#0071E3]/20 shadow-inner">
              <Sparkles className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF] animate-pulse" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-bold text-black dark:text-white tracking-tight">
                  Strategy suggestions
                </span>
                <span className="text-xs text-tars-text-secondary">{recommendations.length} suggestions</span>
              </div>
              <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93] block">
                Review opportunities based on company documents and decisions.
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end md:self-auto">
            <Button
              variant="secondary"
              size="sm"
              loading={generatingRecs}
              icon={<Sparkles className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />}
              onClick={handleGenerateRecommendations}
            >
              Analyze opportunities
            </Button>
            <button
              type="button"
              aria-expanded={radarExpanded} onClick={() => setRadarExpanded(!radarExpanded)}
              className="p-1.5 rounded-lg text-[#8E8E93] hover:text-black dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.05] transition-colors"
              title={radarExpanded ? "Hide suggestions" : "Show suggestions"}
            >
              {radarExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Radar Body */}
        {radarExpanded && (
          <div className="p-4 sm:p-5 space-y-4">
            {/* Notice banner if freshly generated */}
            {radarNotice && (
              <div className="flex items-center justify-between text-[12px] px-3.5 py-2 rounded-xl bg-emerald-500/[0.08] border border-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{radarNotice}</span>
                </div>
                <button
                  onClick={() => setRadarNotice(null)}
                  className="text-emerald-600 dark:text-emerald-400 hover:opacity-75"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Category Filter Bar */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {['ALL', 'REVENUE', 'RUNWAY', 'VELOCITY', 'ARCHITECTURE', 'SECURITY'].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setRecFilterTab(cat)}
                    className={`text-[10px] font-mono uppercase px-2.5 py-1 rounded-full font-semibold transition-all ${
                      recFilterTab === cat
                        ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                        : 'bg-black/[0.04] text-[#6E6E73] dark:bg-white/[0.06] dark:text-[#8E8E93] hover:text-black dark:hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-mono text-[#8E8E93] shrink-0">
                {filteredRecommendations.length} result{filteredRecommendations.length !== 1 ? 's' : ''}
              </span>
            </div>

            {/* Suggestions Cards Grid */}
            {loadingRecs && recommendations.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#8E8E93] flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-[#0071E3]" />
                <span>Preparing suggestions…</span>
              </div>
            ) : filteredRecommendations.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#8E8E93] rounded-[16px] border border-dashed border-black/[0.08] dark:border-white/[0.08] px-4">
                {recommendations.length === 0
                  ? `No strategic recommendations available yet for ${effectiveCompanyName || 'this company'}. Add documents or record a decision to get started.`
                  : 'No recommendations in this category. Click "Analyze opportunities" to refresh this list.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
                {filteredRecommendations.map((rec) => {
                  const badgeStyle = recCategoryBadges[rec.category.toUpperCase()] || recCategoryBadges.STRATEGY;

                  return (
                    <div
                      key={rec.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedRec(rec)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedRec(rec);
                        }
                      }}
                      className="group relative flex flex-col justify-between rounded-[18px] border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#1E1E20] hover:bg-black/[0.02] dark:hover:bg-[#252528] p-4 cursor-pointer transition-all duration-200 hover:shadow-lg hover:border-[#0071E3]/40 dark:hover:border-[#0A84FF]/40 hover:-translate-y-0.5 space-y-3"
                    >
                      <div className="space-y-2.5">
                        {/* Top Row: Category tag & View details hint */}
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`text-[9.5px] font-mono font-bold px-2 py-0.5 rounded-full border ${badgeStyle.bg} ${badgeStyle.text} ${badgeStyle.border}`}
                          >
                            {rec.category}
                          </span>
                          <span className="text-[10px] font-mono text-[#8E8E93] group-hover:text-black dark:group-hover:text-white flex items-center gap-1 transition-colors">
                            Details <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                          </span>
                        </div>

                        {/* Bold Heading */}
                        <h4 className="text-[13.5px] font-bold text-black dark:text-white leading-snug line-clamp-2 min-h-[38px]">
                          {rec.title}
                        </h4>
                      </div>

                      {/* Impact in Green */}
                      <div className="pt-1">
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/[0.10] dark:bg-emerald-500/[0.15] border border-emerald-500/25 px-2.5 py-1.5 rounded-lg w-full">
                          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{rec.estimated_impact}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

        </details>
        <details><summary>Check a proposal</summary>
      {/* Contradiction Detection Surface */}
      <div className="p-4 sm:p-5 rounded-[20px] border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#FF9500]/10 text-[#FF9500] flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[13px] font-semibold text-black dark:text-white block">
                Policy Contradiction Check
              </span>
              <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                Compare a proposal with recorded decisions
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#86868B] dark:text-[#8E8E93]">Sensitivity</span>
            <SegmentedControl
              size="sm"
              options={[
                { value: 'STRICT', label: 'Strict' },
                { value: 'BALANCED', label: 'Balanced' },
                { value: 'RELAXED', label: 'Relaxed' },
              ]}
              value={sensitivity}
              onChange={(v) => setSensitivity(v as any)}
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
          <input
            type="text"
            value={testProposal}
            onChange={e => {
              checkId.current++;
              setCheckingContradiction(false);
              setContradictionResult(null);
              setCheckError('');
              setTestProposal(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                runContradictionCheck();
              }
            }}
            placeholder="Test a pending strategic proposal (e.g. 'Build bespoke enterprise integration')..."
            className="flex-1 px-4 py-2.5 text-[13px] rounded-full border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.05] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-black/10 dark:focus:ring-white/10 focus:border-black dark:focus:border-white transition-all"
          />
          <Button
            variant="secondary"
            size="sm"
            loading={checkingContradiction}
            onClick={() => runContradictionCheck()}
          >
            Check Contradiction
          </Button>
        </div>

        {/* Quick Test Pill Suggestions */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#8E8E93]">
          <span className="text-[11px]">Quick test:</span>
          {[
            'Build custom bespoke SAML auth for enterprise lead',
            'Spin up AWS S3 bucket for storing customer attachments',
            'Branch code into separate enterprise repo with custom fork',
          ].map((sample, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setTestProposal(sample);
                runContradictionCheck(sample);
              }}
              className="text-[11px] px-2.5 py-1 rounded-full bg-black/[0.04] dark:bg-white/[0.06] text-[#3C3C43] dark:text-[#EBEBF5] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] transition-colors truncate max-w-[280px]"
            >
              "{sample}"
            </button>
          ))}
        </div>

        {checkError && <p role="alert" className="text-sm text-red-600">{checkError}</p>}
        {contradictionResult && !contradictionResult.has_conflict && <p role="status" className="text-sm">{contradictionResult.explanation || 'No conflicts found.'}</p>}
        {contradictionResult?.has_conflict && (
          <InlineNotice
            type="warning"
            title="Strategic Contradiction Detected"
            action={
              contradictionResult.conflicting_decision_id ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const found = decisions.find(
                      (d) => d.id === contradictionResult.conflicting_decision_id
                    );
                    if (found) {clearFilters();setSelectedDecision(found);onSelectDecision(found.id)}
                  }}
                >
                  View Decision #{contradictionResult.conflicting_decision_id}
                </Button>
              ) : undefined
            }
          >
            {contradictionResult.explanation}
          </InlineNotice>
        )}
      </div>

        </details>
      </div>
      {/* Main Ledger Split or Empty State with Windowed Viewport */}
      {decisions.length === 0 ? (
        <EmptyState
          icon={<Scale className="w-5 h-5 text-[#8E8E93]" />}
          title="No strategic decisions recorded yet"
          description="Record your first decision so your team can find the context later."
          actionLabel="Record First Decision"
          onAction={() => setRecordDialogOpen(true)}
        />
      ) : (
        <div className="ledger-grid grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Decision Ledger List */}
          <div className="lg:col-span-5 flex flex-col h-full space-y-3">
            <div className="ledger-search">
              <label><Search size={16}/><input type="search" aria-label="Search decisions" placeholder="Find a decision" value={terms} onChange={e=>setTerms(e.target.value)}/></label>
              <select value={filterTab} aria-label="Filter decisions" onChange={e=>setFilterTab(e.target.value)}>
                <option value="ALL">All records</option>
                <optgroup label="Status">{Array.from(new Set(['ACTIVE','SUPERSEDED',...decisions.map(d=>d.lifecycle_status||'ACTIVE')])).map(v=><option key={v} value={v}>{v[0]+v.slice(1).toLowerCase()}</option>)}</optgroup>
                <optgroup label="Category">{Array.from(new Set(decisions.map(d=>d.category).filter(Boolean))).sort().map(v=><option key={v} value={v}>{v[0]+v.slice(1).toLowerCase()}</option>)}</optgroup>
              </select>
              <div><span role="status">{filteredDecisions.length} of {decisions.length} {decisions.length===1?'record':'records'}</span>
              <button aria-pressed={density==='compact'} onClick={()=>setDensity(density==='compact'?'comfortable':'compact')}>Compact view</button></div>
            </div>
            {/* Scrollable list */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-2">
              {filteredDecisions.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8E8E93] rounded-[16px] border border-dashed border-black/[0.08] dark:border-white/[0.08]">
                  No records match. <button className="underline" onClick={clearFilters}>Clear filters</button>
                </div>
              ) : (
                filteredDecisions.map((dec) => {
                  const isSelected = selectedDecision?.id === dec.id;
                  const isCompact = density === 'compact';
                  const isSuperseded = (dec.lifecycle_status || '').toUpperCase() === 'SUPERSEDED';

                  return (
                    <div
                      key={dec.id} data-density={density} className="decision-entry" role="button" tabIndex={0} aria-pressed={isSelected}
                      onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.currentTarget.click()}}}
                      onClick={() => {
                        setSelectedDecision(dec);
                        onSelectDecision(dec.id);
                        if (window.innerWidth<1024) requestAnimationFrame(()=>document.querySelector('.ledger-grid>div:last-child')?.scrollIntoView({block:'start'}));
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span
                          className={`font-mono text-[11px] font-bold ${
                            isSelected
                              ? 'text-[#0071E3] dark:text-[#0A84FF]'
                              : 'text-black dark:text-white'
                          }`}
                        >
                          {dec.id}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {dec.category && (
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                                categoryColors[dec.category] || categoryColors.STRATEGY
                              }`}
                            >
                              {dec.category}
                            </span>
                          )}
                          <StatusLabel
                            size="sm"
                            status={isSuperseded ? 'superseded' : 'success'}
                            label={dec.lifecycle_status || 'ACTIVE'}
                          />
                        </div>
                      </div>
                      <h4
                        className={`font-semibold text-black dark:text-white leading-snug ${
                          isCompact ? 'text-[12px] truncate' : 'text-[13px]'
                        }`}
                      >
                        {dec.title}
                      </h4>
                      {!isCompact && (
                        <p className="text-[12px] text-[#6E6E73] dark:text-[#8E8E93] line-clamp-2 mt-1 leading-snug">
                          {dec.chosen_option}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Decision Detail */}
          <div className="ledger-detail lg:col-span-7 h-full flex flex-col">
            {selectedDecision ? (
              <div className="h-full flex flex-col rounded-[20px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] shadow-sm overflow-hidden">
                {/* Accent top bar */}
                <div className="h-0.5 bg-[var(--spot)] shrink-0" />

                <div key={selectedDecision.id} className="decision-page p-5 sm:p-6 space-y-5 flex-1 overflow-y-auto">
                  {/* Header */}
                  <div className="pb-4 border-b border-black/[0.06] dark:border-white/[0.06]">
                    <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-bold text-[#8E8E93]">
                          {selectedDecision.id}
                        </span>
                        {selectedDecision.category && (
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                              categoryColors[selectedDecision.category] || categoryColors.STRATEGY
                            }`}
                          >
                            {selectedDecision.category}
                          </span>
                        )}
                        <StatusLabel
                          size="sm"
                          status={
                            (selectedDecision.lifecycle_status || '').toUpperCase() === 'SUPERSEDED'
                              ? 'superseded'
                              : 'success'
                          }
                          label={selectedDecision.lifecycle_status || 'ACTIVE'}
                        />
                        {(() => {
                          const linked = actionItems.filter((item) => item.source_type === 'DECISION' && item.source_id === selectedDecision.id);
                          const openCnt = linked.filter((item) => item.status !== 'DONE').length;
                          const isSuperseded = (selectedDecision.lifecycle_status || '').toUpperCase() === 'SUPERSEDED';
                          const healthLabel = isSuperseded
                            ? 'Superseded'
                            : linked.length === 0
                            ? 'Needs tasks'
                            : openCnt > 0
                            ? `${openCnt} open task${openCnt === 1 ? '' : 's'}`
                            : 'Enforced';
                          const healthStatus = isSuperseded
                            ? 'superseded'
                            : linked.length === 0 || openCnt > 0
                            ? 'warning'
                            : 'success';
                          return <StatusLabel size="sm" status={healthStatus} label={healthLabel} />;
                        })()}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Shield className="w-3.5 h-3.5" />}
                          onClick={() => {
                            setEnforceError('');
                            setEnforcePattern('');
                            setEnforceTargetGlobs('**/*.py, **/*.ts, **/*.tsx');
                            setEnforceSeverity('HIGH');
                            setEnforceDialogOpen(true);
                          }}
                        >
                          Enforce as code rule
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Edit3 className="w-3.5 h-3.5" />}
                          onClick={() => handleOpenEdit(selectedDecision)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Archive className="w-3.5 h-3.5" />}
                          onClick={() => { setSupersededByVal(''); setSupersedeDialogOpen(true); }}
                        >
                          Supersede
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Trash2 className="w-3.5 h-3.5 text-[#FF3B30]" />}
                          onClick={() => setPurgeDialogOpen(true)}
                        >
                          Purge
                        </Button>
                      </div>
                    </div>
                    <h3 id="decision-record-title" tabIndex={-1} className="text-lg sm:text-xl font-bold tracking-tight text-black dark:text-white leading-snug">
                      {selectedDecision.title}
                    </h3>
                    {enforceNotice && (
                      <p role="status" className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">
                        {enforceNotice}
                      </p>
                    )}
                  </div>

                  {selectedDecision.lifecycle_status?.toUpperCase() === 'SUPERSEDED' && (
                    <aside className="decision-replacement" aria-label="Decision history">
                      <p>{replacement ? 'Replaced by' : replacementId ? 'Replacement record' : 'Superseded decision'}</p>
                      {replacement ? (
                        <button type="button" onClick={openReplacement}>{replacement.title}</button>
                      ) : replacementId ? <span>{replacementId}</span> : null}
                    </aside>
                  )}

                  <section className="decision-choice" aria-label="Chosen option">
                    <h4>Decision</h4>
                    <p>{selectedDecision.chosen_option || 'No choice recorded.'}</p>
                  </section>

                  {(selectedDecision.context || !!selectedDecision.drivers?.length) && (
                    <section className="decision-reading">
                      <h4>Why this decision was made</h4>
                      {selectedDecision.context && <p>{selectedDecision.context}</p>}
                      {!!selectedDecision.drivers?.length && (
                        <ul>{selectedDecision.drivers.map((driver, index) => <li key={index}>{driver}</li>)}</ul>
                      )}
                    </section>
                  )}

                  {!!selectedDecision.options_considered?.length && (
                    <section className="decision-reading">
                      <h4>Alternatives considered</h4>
                      <ul>{selectedDecision.options_considered.map((option, index) => <li key={index}>{option}</li>)}</ul>
                    </section>
                  )}

                  {(selectedDecision.source_id || selectedDecision.source_excerpt) && (
                    <section className="decision-reading" aria-label="Source evidence">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4>Source evidence</h4>
                        {selectedDecision.source_id && onNavigateSource && (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<ExternalLink className="w-3.5 h-3.5" />}
                            onClick={() => onNavigateSource(
                              selectedDecision.source_type || 'CALL',
                              selectedDecision.source_id!,
                              selectedDecision.source_offset,
                              selectedDecision.source_excerpt
                            )}
                          >
                            Open source
                          </Button>
                        )}
                      </div>
                      {selectedDecision.source_excerpt && (
                        <blockquote className="text-xs sm:text-sm text-[var(--subtle)] border-l-2 border-[var(--line)] pl-3 italic">
                          {selectedDecision.source_excerpt}
                        </blockquote>
                      )}
                      {selectedDecision.source_id && (
                        <p className="text-[11px] font-mono text-[#8E8E93] mt-1">
                          {selectedDecision.source_type || 'SOURCE'}: {selectedDecision.source_id}
                          {selectedDecision.source_offset ? ` · ${selectedDecision.source_offset}` : ''}
                        </p>
                      )}
                    </section>
                  )}

                  <section className="decision-reading" aria-label="Decision follow-up">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4>Follow-up tasks</h4>
                      <Button variant="secondary" size="sm" onClick={() => onAddFollowUp({ id: selectedDecision.id, title: selectedDecision.title })}>
                        Add follow-up task
                      </Button>
                    </div>
                    {followUps.length === 0 ? <p>No follow-up tasks recorded.</p> : (
                      <ul className="space-y-1">
                        {followUps.map(task => (
                          <li key={task.id}>
                            <button type="button" className="flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg px-2 py-2 text-left hover:bg-[var(--stock)]" onClick={() => onOpenFollowUp(task.id)}>
                              <span>{task.title || task.description}</span>
                              <small className="text-[var(--subtle)]">{task.owner} · {{ OPEN: 'Open', IN_PROGRESS: 'In progress', DONE: 'Done' }[task.status] ?? task.status}</small>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  {earlierWork.length > 0 && <section className="decision-reading" aria-label="Open work from earlier decisions">
                    <h4>Open work from earlier decisions</h4>
                    <ul className="space-y-1">
                      {earlierWork.map(task => (
                        <li key={task.id}>
                          <button type="button" className="w-full rounded-lg px-2 py-2 text-left hover:bg-[var(--stock)]"
                            onClick={() => onOpenFollowUp(task.id)}>
                            <span className="block">{task.title || task.description}</span>
                            <span className="block text-xs text-[var(--subtle)]">
                              {predecessors.get(task.source_id)?.title} · {task.owner} · {task.status === 'OPEN' ? 'Open' : 'In progress'}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>}

                  {/* Footer */}
                  <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between text-[11px] text-[#8E8E93]">
                    <div className="flex items-center gap-1.5">
                      <GitCommit className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                      <span className="font-mono">{new Date(selectedDecision.timestamp < 10_000_000_000 ? selectedDecision.timestamp * 1000 : selectedDecision.timestamp).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span>
                    </div>
                    <span className="font-mono">Clearance: {selectedDecision.clearance || 'ALL_TEAM'}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center p-8 rounded-[20px] border border-black/[0.08] dark:border-white/[0.10] bg-white/50 dark:bg-[#1C1C1E]/50 text-xs text-[#8E8E93]">
                Choose a record to read the decision.
              </div>
            )}
          </div>
        </div>
      )}

      {/* What-If Simulation Drawer */}
      <Drawer
        isOpen={simulationOpen}
        onClose={() => setSimulationOpen(false)}
        title="What-if simulation"
        subtitle="Runway uses workspace figures or sample defaults. The model assumes at least $10,000 in monthly spending."
        width="max-w-md sm:max-w-xl"
      >
        <div className="space-y-5">
          <div className="p-4 rounded-[16px] border border-black/[0.08] dark:border-white/[0.10] bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 space-y-3">
            <div className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider">
              Assumptions
            </div>
            <div>
              <label htmlFor="simScenarioPrompt" className="text-[12px] font-semibold text-black dark:text-white block mb-1">
                Proposed change
              </label>
              <input
                type="text"
                id="simScenarioPrompt" value={simScenarioPrompt}
                onChange={(e) => setSimScenarioPrompt(e.target.value)}
                placeholder="e.g. What if key enterprise deployment is delayed by 30 days?"
                className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
              />
            </div>

            <div className="assumptions">
              <div>
                <label htmlFor="simBurnDelta" className="text-[11px] font-semibold text-black dark:text-white block mb-1">
                  Monthly change · {simBurnDelta<0?"−":"+"}${Math.abs(simBurnDelta/1000)}k
                </label>
                <input
                  type="range"
                  min={-50000}
                  max={50000}
                  step={1000}
                  id="simBurnDelta" value={simBurnDelta}
                  onChange={(e) => setSimBurnDelta(Number(e.target.value))}
                  className="w-full accent-[#0071E3]"
                />
              </div>
              <div>
                <label htmlFor="simTimelineShift" className="text-[11px] font-semibold text-black dark:text-white block mb-1">
                  Delay · {simTimelineShift} days
                </label>
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={1}
                  id="simTimelineShift" value={simTimelineShift}
                  onChange={(e) => setSimTimelineShift(Number(e.target.value))}
                  className="w-full accent-[#0071E3]"
                />
              </div>
              <div>
                <label htmlFor="simDevsReallocated" className="text-[11px] font-semibold text-black dark:text-white block mb-1">
                  Developers · {simDevsReallocated}
                </label>
                <input
                  type="range"
                  min={0}
                  max={6}
                  id="simDevsReallocated" value={simDevsReallocated}
                  onChange={(e) => setSimDevsReallocated(Number(e.target.value))}
                  className="w-full accent-[#0071E3]"
                />
              </div>
            </div>

            {simulationError && <p role="alert" className="text-red-600 text-sm">{simulationError}</p>}
            <Button
              variant="primary"
              size="sm"
              loading={simulating}
              onClick={handleRunSimulation}
              className="w-full mt-1"
            >
              Run simulation
            </Button>
          </div>

          {simResult && (
            <div className="space-y-4 animate-slide-up">
              <section className="runway" aria-live="polite">
                <span className="plate-caption">Estimated runway</span>
                {([['Current',simResult.baseline_runway_months],['Scenario',simResult.simulated_runway_months]] as const).map(([label,months])=>
                  <div key={label}><span>{label}</span><i style={{width:(100*months/Math.max(1,simResult.baseline_runway_months,simResult.simulated_runway_months))+'%'}}/><strong>{months} mo</strong></div>)}
                <p>Change {simResult.runway_delta_months>0?'+':''}{simResult.runway_delta_months} months</p>
              </section>

              {simResult.compromised_clients && simResult.compromised_clients.length > 0 && (
                <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] space-y-2">
                  <div className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider flex items-center justify-between">
                    <span>Commitments at risk</span>
                    <span className="text-[#FF3B30] font-mono">
                      {simResult.compromised_clients.length} at risk
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {simResult.compromised_clients.map((c, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-[10px] bg-[#FF3B30]/[0.05] dark:bg-[#FF453A]/[0.08] border border-[#FF3B30]/15 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold text-black dark:text-white block">{c.client}</span>
                          <span className="text-[#8E8E93] text-[11px]">{c.commitment}</span>
                        </div>
                        <span className="font-mono font-bold text-[#FF3B30] shrink-0 ml-2">
                          {c.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 border-l-4 border-l-black dark:border-l-white space-y-2">
                <div className="text-[11px] font-bold text-black dark:text-white uppercase tracking-wider">
                  Strategic Synthesis
                </div>
                <p className="text-[13px] text-[#1D1D1F] dark:text-[#EBEBF5] leading-relaxed">
                  {simResult.strategic_narrative}
                </p>
              </div>

              {simResult.pre_populated_adr && (
                <div className="pt-2">
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Sparkles className="w-3.5 h-3.5" />}
                    onClick={handleRatifyFromSimulation}
                    className="w-full"
                  >
                    Ratify as ADR Decision
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </Drawer>

      {/* Record Decision Dialog */}
      <Dialog
        isOpen={recordDialogOpen}
        onClose={() => setRecordDialogOpen(false)}
        title="Record a decision"
        description="Give the decision a title and describe what the team chose."
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setRecordDialogOpen(false)}>
              Cancel
            </Button>
            {saveError && <span role="alert" className="text-red-500 text-xs">{saveError}</span>}
            <Button variant="primary" size="sm" disabled={saving || !newTitle.trim() || !newChoice.trim()} onClick={() => runMutation(handleSaveDecision)}>
              Ratify Decision
            </Button>
          </>
        }
      >
        <div className="space-y-3.5 py-1">
          <div>
            <label htmlFor="newTitle" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Title
            </label>
            <input
              type="text"
              id="newTitle" value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Release on Fridays"
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
            />
          </div>
          <div>
            <label htmlFor="newCategory" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Category
            </label>
            <select
              id="newCategory" value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as any)}
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 appearance-none transition-all"
            >
              <option value="STRATEGY">Strategy</option>
              <option value="ENGINEERING">Engineering</option>
              <option value="SECURITY">Security</option>
              <option value="PRODUCT">Product</option>
            </select>
          </div>
          <div>
            <label htmlFor="newContext" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Context and trade-offs
            </label>
            <textarea
              rows={3}
              id="newContext" value={newContext}
              onChange={(e) => setNewContext(e.target.value)}
              placeholder="What trade-offs or constraints drove this decision?"
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 resize-none transition-all"
            />
          </div>
          <div>
            <label htmlFor="newChoice" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Decision
            </label>
            <textarea
              rows={2}
              id="newChoice" value={newChoice}
              onChange={(e) => setNewChoice(e.target.value)}
              placeholder="What did the team decide?"
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 resize-none transition-all"
            />
          </div>
        </div>
      </Dialog>

      {/* Edit Decision Dialog */}
      <Dialog
        isOpen={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        title={`Edit Decision ${selectedDecision?.id}`}
        description="Modify context, chosen policy, or lifecycle status."
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditDialogOpen(false)}>
              Cancel
            </Button>
            {saveError && <span role="alert" className="text-red-500 text-xs">{saveError}</span>}
            <Button variant="primary" size="sm" disabled={saving || !editTitle.trim() || !editChoice.trim()} onClick={() => runMutation(handleSaveEdit)}>
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3.5 py-1">
          <div>
            <label htmlFor="editTitle" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Title
            </label>
            <input
              type="text"
              id="editTitle" value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
            />
          </div>
          <div>
            <label htmlFor="editStatus" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Lifecycle Status
            </label>
            <select
              id="editStatus" value={editStatus}
              onChange={(e) => setEditStatus(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 appearance-none transition-all"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="SUPERSEDED">SUPERSEDED</option>
              <option value="REPEALED">REPEALED</option>
            </select>
          </div>
          <div>
            <label htmlFor="editContext" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Context and trade-offs
            </label>
            <textarea
              rows={3}
              id="editContext" value={editContext}
              onChange={(e) => setEditContext(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 resize-none transition-all"
            />
          </div>
          <div>
            <label htmlFor="editChoice" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Decision
            </label>
            <textarea
              rows={2}
              id="editChoice" value={editChoice}
              onChange={(e) => setEditChoice(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 resize-none transition-all"
            />
          </div>
        </div>
      </Dialog>

      {/* Supersede Confirmation Dialog */}
      <Dialog
        isOpen={supersedeDialogOpen}
        onClose={() => setSupersedeDialogOpen(false)}
        title={`Supersede Decision ${selectedDecision?.id}`}
        description="The replacement will show open work from this decision."
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setSupersedeDialogOpen(false)}>
              Cancel
            </Button>
            {saveError && <span role="alert" className="text-red-500 text-xs">{saveError}</span>}
            <Button variant="primary" size="sm" disabled={saving} onClick={() => runMutation(handleSoftSupersede)}>
              Confirm Supersede
            </Button>
          </>
        }
      >
        <div className="space-y-3 py-1">
          <p className="text-[13px] text-black dark:text-white">
            Decision <span className="font-mono font-bold">{selectedDecision?.id}</span> (
            <em>{selectedDecision?.title}</em>) will be marked as superseded.
          </p>
          <div>
            <label htmlFor="replacement-decision" className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider block mb-1">
              Replacement decision
            </label>
            <select
              id="replacement-decision"
              value={supersededByVal}
              onChange={(e) => setSupersededByVal(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all font-mono"
            >
              <option value="">No replacement</option>
              {decisions.filter(decision => decision.id !== selectedDecision?.id
                && (decision.lifecycle_status || 'ACTIVE').toUpperCase() === 'ACTIVE')
                .map(decision => <option key={decision.id} value={decision.id}>{decision.title} ({decision.id})</option>)}
            </select>
          </div>
        </div>
      </Dialog>

      {/* Hard Purge Confirmation Dialog */}
      <Dialog
        isOpen={purgeDialogOpen}
        onClose={() => setPurgeDialogOpen(false)}
        title={`Permanently Purge Decision ${selectedDecision?.id}?`}
        description="Warning: Hard purge permanently detaches and deletes this node from the Kùzu graph database."
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setPurgeDialogOpen(false)}>
              Cancel
            </Button>
            {saveError && <span role="alert" className="text-red-500 text-xs">{saveError}</span>}
            <Button variant="destructive" size="sm" disabled={saving} onClick={() => runMutation(handleHardPurge)}>
              Purge Node
            </Button>
          </>
        }
      >
        <div className="p-3 rounded-[12px] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.10] border border-[#FF3B30]/20 text-xs text-[#C0392B] dark:text-[#FF453A] space-y-1">
          <p className="font-semibold">This action cannot be undone.</p>
          <p>
            The node <span className="font-mono">{selectedDecision?.id}</span> and its relationship
            edges will be removed from the graph store.
          </p>
        </div>
      </Dialog>

      {/* Strategic Growth Vector Detailed Summary Dialog */}
      <Dialog
        isOpen={Boolean(selectedRec)}
        onClose={() => setSelectedRec(null)}
        title={selectedRec?.title || 'Strategic Growth Vector'}
        description="Review the assumptions before adopting this suggestion."
        width="max-w-2xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="ghost"
              size="sm"
              icon={<Trash2 className="w-3.5 h-3.5 text-[#FF3B30]" />}
              onClick={() => {
                if (selectedRec) {
                  handleDismissRec(selectedRec.id);
                  setSelectedRec(null);
                }
              }}
            >
              Dismiss
            </Button>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={<Play className="w-3.5 h-3.5" />}
                onClick={() => {
                  if (selectedRec) {
                    handleSimulateRec(selectedRec);
                    setSelectedRec(null);
                  }
                }}
              >
                Run What-If Simulation
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => {
                  if (selectedRec) {
                    handlePromoteToDecision(selectedRec);
                    setSelectedRec(null);
                  }
                }}
              >
                Draft as ADR Proposal
              </Button>
            </div>
          </div>
        }
      >
        {selectedRec && (
          <div className="space-y-4 py-1">
            {/* Meta & Impact Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-black/[0.02] dark:bg-white/[0.03] border border-black/[0.05] dark:border-white/[0.07]">
              <div className="flex items-center gap-2">
                <span
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                    (recCategoryBadges[selectedRec.category.toUpperCase()] || recCategoryBadges.STRATEGY).bg
                  } ${
                    (recCategoryBadges[selectedRec.category.toUpperCase()] || recCategoryBadges.STRATEGY).text
                  } ${
                    (recCategoryBadges[selectedRec.category.toUpperCase()] || recCategoryBadges.STRATEGY).border
                  }`}
                >
                  {selectedRec.category}
                </span>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
                  {selectedRec.priority} PRIORITY
                </span>
              </div>
              <div className="inline-flex items-center gap-1.5 text-[12px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/[0.12] dark:bg-emerald-500/[0.18] border border-emerald-500/30 px-3 py-1 rounded-lg">
                <TrendingUp className="w-4 h-4 shrink-0" />
                <span>{selectedRec.estimated_impact}</span>
              </div>
            </div>

            {/* Strategic Rationale */}
            <div className="space-y-1.5 p-3.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08]">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#8E8E93] font-semibold block">
                Strategic Rationale & Grounding:
              </span>
              <p className="text-[13px] text-[#3C3C43] dark:text-[#EBEBF5] leading-relaxed">
                {selectedRec.rationale}
              </p>
            </div>

            {/* Action Vectors Checklist */}
            {selectedRec.actionable_steps && selectedRec.actionable_steps.length > 0 && (
              <div className="space-y-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#8E8E93] font-semibold block">
                  Action Vectors & Execution Steps:
                </span>
                <div className="space-y-1.5">
                  {selectedRec.actionable_steps.map((step, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.03] border border-black/[0.04] dark:border-white/[0.06]"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span className="text-[12.5px] text-[#2C2C2E] dark:text-[#D1D1D6] leading-snug">
                        {step}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Supporting Citations */}
            {selectedRec.supporting_citations && selectedRec.supporting_citations.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#8E8E93] font-semibold block">
                  Supporting Institutional Citations:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedRec.supporting_citations.map((cite, idx) => (
                    <span
                      key={idx}
                      className="text-[11px] font-mono bg-black/[0.05] dark:bg-white/[0.08] text-[#48484A] dark:text-[#AEAEB2] px-2.5 py-1 rounded-md border border-black/[0.06] dark:border-white/[0.08]"
                    >
                      {cite}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Dialog>

      <Dialog
        isOpen={enforceDialogOpen}
        onClose={() => { if (!enforcingRule) setEnforceDialogOpen(false); }}
        title="Enforce decision as code rule"
        description="Turn this architectural decision into a deterministic rule checked during repository scans."
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!selectedDecision || enforcingRule) return;
            const patterns = enforcePattern.split('\n').map((s) => s.trim()).filter(Boolean);
            const globs = enforceTargetGlobs.split(',').map((s) => s.trim()).filter(Boolean);
            if (patterns.length === 0) {
              setEnforceError('Enter at least one forbidden regex pattern.');
              return;
            }
            setEnforceError('');
            setEnforcingRule(true);
            try {
              const res = await decisionsApi.enforceDecision(selectedDecision.id, {
                forbidden_patterns: patterns,
                target_files: globs,
                severity: enforceSeverity,
              });
              setEnforceNotice(`Enforced as code rule ${res.rule_id}`);
              setEnforceDialogOpen(false);
            } catch (err) {
              setEnforceError(err instanceof Error ? err.message : 'Could not save code rule.');
            } finally {
              setEnforcingRule(false);
            }
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="enforce-pattern-input" className="block text-xs font-semibold text-black dark:text-white">
              Forbidden code pattern (regex, one per line)
            </label>
            <textarea
              id="enforce-pattern-input"
              rows={2}
              value={enforcePattern}
              onChange={(e) => setEnforcePattern(e.target.value)}
              placeholder="e.g. pickle\.loads\(|localStorage\.setItem"
              className="w-full px-3 py-2 text-xs font-mono rounded-[10px] border border-black/[0.12] dark:border-white/[0.16] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="enforce-globs-input" className="block text-xs font-semibold text-black dark:text-white">
                Target file globs
              </label>
              <input
                id="enforce-globs-input"
                type="text"
                value={enforceTargetGlobs}
                onChange={(e) => setEnforceTargetGlobs(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-[10px] border border-black/[0.12] dark:border-white/[0.16] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="enforce-severity-select" className="block text-xs font-semibold text-black dark:text-white">
                Severity
              </label>
              <select
                id="enforce-severity-select"
                value={enforceSeverity}
                onChange={(e) => setEnforceSeverity(e.target.value as 'HIGH' | 'CRITICAL' | 'MEDIUM')}
                className="w-full px-3 py-1.5 text-xs rounded-[10px] border border-black/[0.12] dark:border-white/[0.16] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white"
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
              </select>
            </div>
          </div>
          {enforceError && <p role="alert" className="text-xs text-[#FF3B30]">{enforceError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setEnforceDialogOpen(false)} disabled={enforcingRule}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={enforcingRule}>
              Save code rule
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
