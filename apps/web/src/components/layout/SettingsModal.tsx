import { Mark } from '../primitives/Mark';
import {useModal} from '../primitives/useModal';
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../primitives/Button';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { api } from '../../services/client';
import {
  Sliders,
  Shield,
  Activity,
  BookOpen,
  Volume2,
  CheckCircle2,
  Cpu,
  Layers,
  ArrowUpRight,
  GitBranch,
  X,
  Play,
  RotateCw,
  Database,
  Trash2,
  RefreshCw,
  AlertCircle,
  Download,
} from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenGenesis?: () => void;
  canManageInstallation?: boolean;
}

type SettingsTab = 'genesis' | 'governor' | 'airgap' | 'acronyms' | 'taxonomy' | 'data';

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, onOpenGenesis, canManageInstallation = true }) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('genesis');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);


  // Genesis Interview state
  const [genesisStep, setGenesisStep] = useState(1);
  const [genesisAnswer, setGenesisAnswer] = useState('');
  const [genesisGenerating, setGenesisGenerating] = useState(false);
  const [genesisComplete, setGenesisComplete] = useState(false);

  const [answers, setAnswers] = useState<string[]>([]);
  const [interviewError, setInterviewError] = useState('');
  const [worker, setWorker] = useState<{whisper: {is_paused:boolean; queued_count:number; completed_count:number; failed_count:number}; watcher:{is_running:boolean}} | null>(null);
  const [workerError, setWorkerError] = useState('');
  const [updating, setUpdating] = useState(false);
  const [licenseInfo, setLicenseInfo] = useState<{ status: string; tier: string; company?: string; max_seats?: number } | null>(null);
  async function loadWorker(action?: 'pause' | 'resume') {
    setWorkerError('');
    setUpdating(true);
    try {
      if (action) {
        const result = await fetch('/api/ingestion/qos/' + action, {method:'POST'});
        if (!result.ok) throw new Error();
      }
      const result = await fetch('/api/ingestion/status');
      if (!result.ok) throw new Error();
      setWorker(await result.json());
    } catch {
      setWorker(null);
      setWorkerError('Worker status unavailable. Check your connection and refresh.');
    } finally {
      setUpdating(false);
    }
  }
  React.useEffect(() => {
    if (isOpen && activeTab === 'governor') loadWorker();
    if (isOpen && activeTab === 'data' && canManageInstallation) {
      fetch('/api/core/license')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) setLicenseInfo(d); })
        .catch(() => {});
    }
  }, [isOpen, activeTab, canManageInstallation]);
  const panel = useModal(isOpen, onClose);
  React.useEffect(() => {
    panel.current?.querySelector('.preference-content')?.scrollTo(0,0);
  }, [activeTab]);


  // Air-Gap Testing state
  const [socketTesting, setSocketTesting] = useState(false);


  // Acronyms state
  const [acronyms, setAcronyms] = useState<{ term: string; definition: string }[]>([
    { term: 'BGE', definition: 'BAAI General Embedding model for local sub-15ms vector queries' },
    { term: 'AST', definition: 'Abstract Syntax Tree parsed via native C-bindings in Tree-sitter' },
    { term: 'MADR', definition: 'Markdown Architecture Decision Record living in docs/adr/' },
    { term: 'VPC', definition: 'Virtual Private Cloud network container required by enterprise NDAs' },
  ]);
  const [newTerm, setNewTerm] = useState('');
  const [newDef, setNewDef] = useState('');

  // Taxonomy & Tone state
  const [taxonomy, setTaxonomy] = useState<'B2B SaaS' | 'DeepTech' | 'D2C' | 'Agency'>('B2B SaaS');
  const [tone, setTone] = useState<'Socratic Guide' | "Devil's Advocate" | 'Concise Executive'>('Concise Executive');

  // Air-gap audit logs state — must be declared before any early returns (Rules of Hooks)
  const [auditLogs, setAuditLogs] = useState<string[]>([
    'Run a check to see local service availability.'
  ]);

  const rawProfile = localStorage.getItem('tars_current_user_profile') || '';
  let profileSlug = 'default';
  try {
    const parsed = rawProfile ? JSON.parse(rawProfile) : null;
    profileSlug = parsed?.id || parsed?.name || 'default';
  } catch { /* ignore malformed profile */ }
  const prefsKey = 'tars-prefs-' + profileSlug;
  const legacyPrefsKey = 'tars-prefs-' + rawProfile;
  const [loaded, setLoaded] = useState(false);
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(prefsKey) || localStorage.getItem(legacyPrefsKey);
      if (raw) {
        const prefs = JSON.parse(raw);
        if (Array.isArray(prefs.acronyms)) setAcronyms(prefs.acronyms);
        if (prefs.taxonomy) setTaxonomy(prefs.taxonomy);
        if (prefs.tone) setTone(prefs.tone);
      }
    } catch { /* Use defaults if the saved preferences cannot be read. */ } finally { setLoaded(true); }
  }, [prefsKey, legacyPrefsKey]);
  React.useEffect(() => {
    if (loaded && isOpen) localStorage.setItem(prefsKey, JSON.stringify({acronyms, taxonomy, tone}));
  }, [loaded, isOpen, prefsKey, acronyms, taxonomy, tone]);

  if (!isOpen) return null;

  const handleGenesisSubmit = async () => {
    if (!genesisAnswer.trim()) return;
    setInterviewError('');
    setGenesisGenerating(true);
    try {
      if (genesisStep === 3) {
        // Ratify Genesis founding decision into Kùzu
        const result = await fetch('/api/cortex/decisions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Founding Thesis & Genesis Commitments',
            category: 'STRATEGY',
            context: answers.join('\n\n'),
            chosen_option: genesisAnswer.trim(),
            clearance: 'ALL_TEAM',
          }),
        });
        if (!result.ok) throw new Error();
      } else setAnswers(prev => [...prev, genesisAnswer.trim()]);
      if (genesisStep < 3) {
        setGenesisStep((prev) => prev + 1);
        setGenesisAnswer('');
      } else {
        setGenesisComplete(true);
      }
    } catch (e) {
      setInterviewError('Could not save the decision. Your answers are preserved. Retry when the gateway is available.');
    } finally {
      setGenesisGenerating(false);
    }
  };

  const handleTestAirGap = async () => {
    setSocketTesting(true);
    const startTime = performance.now();
    try {
      const [res, auditRes] = await Promise.all([
        fetch('/api/core/system/status'),
        fetch('/api/core/audit/mcp?limit=8').catch(() => null),
      ]);
      const elapsed = Math.round(performance.now() - startTime);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const lines = [
        `Gateway online · ${elapsed} ms`,
        `Database · ${data.database || 'Unknown'}`,
        `Ollama · ${data.ollama || 'Unknown'}`,
      ];
      if (auditRes && auditRes.ok) {
        const audit = await auditRes.json();
        lines.push(`Ollama Endpoint · ${audit.ollama_url} (Models: ${(audit.installed_models || []).join(', ') || 'none'})`);
        lines.push(`Indexes · ${audit.indexes?.memories ?? 0} memories (${audit.indexes?.memories_fts5 ?? 0} FTS5), ${audit.indexes?.documents ?? 0} docs, ${audit.indexes?.decision_sources ?? 0} decision links`);
        const recs = audit.audit_records || [];
        if (recs.length === 0) {
          lines.push('MCP Audit · No tool invocations recorded yet');
        } else {
          for (const r of recs.slice(0, 5)) {
            lines.push(`MCP [${r.approval_state}] ${r.tool_name} by ${r.actor}${r.error ? ` (err: ${r.error})` : ''}`);
          }
        }
        lines.push('✓ Local services & FTS5 audit verified');
      }
      setAuditLogs(lines);
    } catch (err) {
      setAuditLogs([`Gateway unavailable · ${String(err)}`]);
    } finally {
      setSocketTesting(false);
    }
  };

  const handleAddAcronym = () => {
    if (!newTerm.trim() || !newDef.trim()) return;
    setAcronyms((prev) => [...prev, { term: newTerm.trim().toUpperCase(), definition: newDef.trim() }]);
    setNewTerm('');
    setNewDef('');
  };

  const handleReset = async (type: 'DEMO_ONLY' | 'ALL') => {
    if (!window.confirm(type === 'ALL'
      ? 'Delete indexed documents, memories, decisions, setup data and tasks for this installation? Back up first. Profiles, chat history, recordings and original files remain.'
      : 'Remove sample records from this installation? This cannot be undone.')) return;
    setResetLoading(true);
    setResetSuccess(null);
    try {
      const res = await api.resetWorkspace({
        reset_type: type,
        preserve_users: true,
        preserve_company_profile: type === 'DEMO_ONLY',
      });
      setResetSuccess(
        type === 'DEMO_ONLY'
          ? `Sample demo data purged: ${res.cleared.documents} docs, ${res.cleared.action_items} tasks, ${res.cleared.memories} memories cleared. Sovereign custom workspace preserved.`
          : `Pristine reset complete: ${res.cleared.documents} docs, ${res.cleared.action_items} tasks, ${res.cleared.decisions} decisions cleared. You can now add your own company data.`
      );
      setTimeout(() => {
        window.location.reload();
      }, 1400);
    } catch (err: any) {
      setResetSuccess(`Reset operation failed: ${err.message || 'Unknown error'}`);
    } finally {
      setResetLoading(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in select-none" onClick={onClose}>
      {/* Backdrop */}
      <div className="fixed inset-0 modal-scrim" aria-hidden="true" />

      {/* Modal Dialog */}
      <div
        role="dialog" ref={panel} tabIndex={-1} aria-label="Workspace settings" aria-modal="true"
        className="settings-sheet relative w-full max-w-3xl z-10 flex flex-col animate-apple-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-heading">
          <div className="sheet-brand"><Mark/><h3>Workspace settings</h3></div>
          <button
            aria-label="Close settings" onClick={onClose}
            className="w-7 h-7 rounded-full bg-black/[0.06] dark:bg-white/[0.10] text-[#6E6E73] dark:text-[#8E8E93] hover:text-black dark:hover:text-white hover:bg-black/[0.12] dark:hover:bg-white/[0.18] transition-all flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="settings-tabs">
          <SegmentedControl
            size="sm"
            options={[
              { value: 'genesis', label: 'Setup' },
              { value: 'governor', label: 'Workers' },
              { value: 'airgap', label: 'Status' },
              { value: 'acronyms', label: 'Dictionary' },
              { value: 'taxonomy', label: 'Tone' },
              ...(canManageInstallation ? [{ value: 'data' as const, label: 'Data' }] : []),
            ]}
            value={activeTab}
            onChange={(v) => setActiveTab(v as SettingsTab)}
          />
        </div>

        {/* Body Content */}
        <div key={activeTab} className="preference-content flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* TAB 1: GENESIS COLD-START INTERVIEW */}
          {activeTab === 'genesis' && (
            <div className="space-y-5">
              <section className="setup-summary">
                <div>
                  <h4>Company profile</h4>
                  <p>Update your team details, policies and documents.</p>
                </div>
                {onOpenGenesis && <Button variant="primary" size="sm" icon={<ArrowUpRight size={15}/>} iconPosition="right" onClick={() => {
                  onClose();
                  onOpenGenesis();
                }}>Open setup</Button>}
              </section>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                {/* Left: Interview Dialog */}
                <div className="md:col-span-7 space-y-3">
                  {!genesisComplete ? (
                    <div className="space-y-3">
                      <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] space-y-1 text-xs">
                        <span className="font-semibold text-[#0071E3] dark:text-[#0A84FF] text-[11px]">
                          Question {genesisStep} of 3
                        </span>
                        <p className="text-black dark:text-white font-semibold text-sm">
                          {genesisStep === 1
                            ? "What problem do you solve, and how do you price your product?"
                            : genesisStep === 2
                            ? "Which technical or compliance rules must your team follow?"
                            : "What have you promised customers, and when is it due?"}
                        </p>
                      </div>

                      {interviewError && <p role="alert">{interviewError}</p>}
                      <textarea aria-label="Your answer"
                        rows={3}
                        value={genesisAnswer}
                        onChange={(e) => setGenesisAnswer(e.target.value)}
                        placeholder="Write your answer…"
                        className="w-full p-3.5 text-xs sm:text-sm rounded-[12px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20"
                      />

                      <Button
                        variant="primary"
                        size="sm"
                        loading={genesisGenerating}
                        onClick={handleGenesisSubmit}
                        className="w-full"
                      >
                        {genesisStep === 3 ? "Save founding decision" : "Next question"}
                      </Button>
                    </div>
                  ) : (
                    <div className="p-4 rounded-[14px] border border-[#0A84FF]/[0.25] bg-[#0A84FF]/[0.08] space-y-2 text-xs">
                      <div className="flex items-center gap-1.5 text-[#0071E3] dark:text-[#0A84FF] font-bold text-[13px]">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Genesis Interview Completed!</span>
                      </div>
                      <p className="text-black dark:text-white leading-relaxed">
                        Saved the three answers as a founding decision. Open Decisions to review it.
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setAnswers([]); setGenesisAnswer(""); setGenesisStep(1);
                          setGenesisComplete(false);
                        }}
                      >
                        Start another interview
                      </Button>
                    </div>
                  )}
                </div>

                {/* Right: Live Knowledge Graph Blooming SVG Canvas */}
                <div className="md:col-span-5 space-y-2">
                  <div className="text-[11px] font-semibold text-[#8E8E93] uppercase tracking-wider flex items-center justify-between">
                    <span>Interview progress</span>
                    <span className="font-mono text-[#0071E3] dark:text-[#0A84FF] font-bold">{genesisComplete ? 3 : answers.length} / 3</span>
                  </div>

                  <ol className="divide-y divide-tars-separator">
                    {['Customer & pricing','Technical requirements','Customer commitments'].map((name,i) => (
                      <li key={name} aria-current={!genesisComplete && i===answers.length ? 'step':undefined}
                        className="flex items-center gap-3 py-3 text-xs">
                        {genesisComplete || i < answers.length ? <CheckCircle2 size={18} className="text-emerald-600"/> :
                          <span className="w-[18px] text-center font-mono">{i+1}</span>}
                        {name}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: RESOURCE GOVERNOR */}
          {activeTab === 'governor' && (
            <section className="space-y-5 text-sm p-2">
              <h3 className="text-xl font-semibold">Background processing</h3>
              <p>Pause or resume transcription and folder monitoring for this installation. Work already in progress may finish.</p>
              {workerError && <p role="alert">{workerError}</p>}
              {worker && <>
                <div className="grid grid-cols-3 gap-3">
                  {Object.entries({Queued:worker.whisper.queued_count, Completed:worker.whisper.completed_count, Failed:worker.whisper.failed_count}).map(([name,value]) =>
                    <div key={name} className="p-4 bg-tars-surface-secondary rounded-xl"><strong className="block text-2xl">{value}</strong>{name}</div>)}
                </div>
                <p role="status">Transcription {worker.whisper.is_paused ? 'paused' : 'enabled'} · Folder watcher {worker.watcher.is_running ? 'started' : 'stopped'}</p>
                {canManageInstallation && <Button disabled={updating} onClick={() => loadWorker(worker.whisper.is_paused ? 'resume' : 'pause')}>
                  {worker.whisper.is_paused ? 'Resume workers' : 'Pause workers'}
                </Button>}
              </>}
              <Button variant="ghost" disabled={updating} onClick={() => loadWorker()}>Refresh</Button>
            </section>
          )}

          {activeTab === 'airgap' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-[14px] border border-[#0A84FF]/[0.25] bg-[#0A84FF]/[0.08] space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="w-5 h-5 text-[#0071E3] dark:text-[#0A84FF]" />
                    <span className="text-sm font-bold text-black dark:text-white">
                      Local services
                    </span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full font-mono text-[11px] bg-[#0071E3] text-white font-bold">
                    Gateway
                  </span>
                </div>
                <p className="text-[#3C3C43] dark:text-[#EBEBF5] leading-relaxed">
                  This check reports gateway and model availability. Verify network isolation separately on your host.
                </p>
              </div>

              <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-black dark:text-white">
                    Service status
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={socketTesting}
                    icon={<RotateCw className="w-3.5 h-3.5" />}
                    onClick={handleTestAirGap}
                  >
                    Check now
                  </Button>
                </div>

                <div className="p-4 rounded-[12px] bg-black text-[#0A84FF] font-mono text-xs space-y-1.5 overflow-x-auto select-text">
                  {auditLogs.map((log, idx) => (
                    <div
                      key={idx}
                      className={
                        log.startsWith('✓')
                          ? 'text-white font-bold pt-1 border-t border-white/10 mt-1'
                          : log.includes('BLOCKED')
                          ? 'text-[#34C759]'
                          : log.includes('latency') || log.includes('Direct')
                          ? 'text-[#64D2FF]'
                          : 'text-[#0A84FF]'
                      }
                    >
                      {log}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: ACRONYM DICTIONARY */}
          {activeTab === 'acronyms' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 space-y-1">
                <div className="text-[11px] font-bold text-[#0071E3] dark:text-[#0A84FF] uppercase tracking-wider">
                  Company Vocabulary & Acronym Dictionary
                </div>
                <p className="text-[#6E6E73] dark:text-[#8E8E93] leading-relaxed">
                  Define the terms, acronyms and project names your team uses.
                </p>
              </div>

              {/* Add New Term */}
              <div className="p-3.5 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  aria-label="Term" placeholder="Acronym (e.g. SAML)"
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  className="sm:w-32 px-3 py-2 rounded-[10px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white text-xs"
                />
                <input
                  type="text"
                  aria-label="Definition" placeholder="Definition & domain context"
                  value={newDef}
                  onChange={(e) => setNewDef(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-[10px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white text-xs"
                />
                <Button variant="primary" size="sm" onClick={handleAddAcronym}>
                  Add Term
                </Button>
              </div>

              {/* Acronyms List */}
              <div className="space-y-2">
                {acronyms.map((ac, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-[12px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] flex items-start justify-between gap-3"
                  >
                    <div>
                      <span className="font-mono font-bold text-[#0071E3] dark:text-[#0A84FF] mr-2">{ac.term}</span>
                      <span className="text-black dark:text-white font-medium">{ac.definition}</span>
                    </div>
                    <button
                      aria-label={`Remove ${ac.term}`} onClick={() => setAcronyms((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[#8E8E93] hover:text-[#C0392B] dark:hover:text-[#FF453A]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: TAXONOMY & TONE */}
          {activeTab === 'taxonomy' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] space-y-2">
                <span className="font-bold text-black dark:text-white block">
                  Industry
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['B2B SaaS', 'DeepTech', 'D2C', 'Agency'] as const).map((t) => (
                    <button
                      key={t}
                      aria-pressed={taxonomy === t} onClick={() => setTaxonomy(t)}
                      className={`p-3 rounded-[12px] border text-center transition-all ${
                        taxonomy === t
                          ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black font-bold shadow-xs'
                          : 'border-black/[0.08] dark:border-white/[0.08] bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 text-[#3C3C43] dark:text-[#EBEBF5]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] space-y-2">
                <span className="font-bold text-black dark:text-white block">
                  Role-Based AI Persona Tone Switcher
                </span>
                <div className="space-y-2">
                  {[
                    {
                      name: 'Concise Executive',
                      desc: 'Bullet-pointed, high-density briefings for rapid search and decision making.',
                    },
                    {
                      name: "Devil's Advocate",
                      desc: 'Challenges premises and stresses business models during pitch and PR reviews.',
                    },
                    {
                      name: 'Socratic Guide',
                      desc: 'Patient, pedagogical explanations for junior developer onboarding.',
                    },
                  ].map((t) => (
                    <button aria-pressed={tone === t.name}
                      key={t.name}
                      onClick={() => setTone(t.name as any)}
                      className={`text-left w-full p-3.5 rounded-[12px] border cursor-pointer transition-all ${
                        tone === t.name
                          ? 'border-black/[0.25] dark:border-white/[0.30] bg-[#F5F5F7] dark:bg-[#2C2C2E] font-medium text-black dark:text-white'
                          : 'border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] text-[#6E6E73] dark:text-[#8E8E93] hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="font-bold text-black dark:text-white">{t.name}</div>
                      <div className="text-[11px] text-[#6E6E73] dark:text-[#8E8E93] mt-0.5">{t.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: SOVEREIGN WORKSPACE DATA ISOLATION */}
          {activeTab === 'data' && canManageInstallation && (
            <div className="space-y-5 animate-fade-in">
              <div className="p-4 rounded-[14px] border border-black/[0.08] dark:border-white/[0.10] bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 space-y-2">
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />
                  <span className="text-[11px] font-bold text-[#0071E3] dark:text-[#0A84FF] uppercase tracking-wider">
                    Local storage
                  </span>
                </div>
                <h4 className="text-sm font-bold text-black dark:text-white">
                  Manage workspace data
                </h4>
                <p className="text-xs text-[#6E6E73] dark:text-[#8E8E93] leading-relaxed">
                  Choose which records to remove. Back up the workspace before resetting shared data.
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {licenseInfo && (
                    <span className="text-[11px] font-mono text-[#6E6E73] dark:text-[#8E8E93]">
                      License: {licenseInfo.tier} ({licenseInfo.status})
                      {licenseInfo.company ? ` · ${licenseInfo.company}` : ''}
                    </span>
                  )}
                  <a
                    href="/api/core/audit/export?download=1"
                    download="tars-audit-bundle.json"
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-[10px] border border-black/[0.10] dark:border-white/[0.14] bg-white dark:bg-[#1C1C1E] text-black dark:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.08]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download audit bundle</span>
                  </a>
                </div>
              </div>

              {resetSuccess && (
                <div className="p-4 rounded-[14px] border border-[#34C759]/30 bg-[#34C759]/10 text-[#34C759] text-xs font-semibold flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{resetSuccess}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-[18px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] space-y-3 flex flex-col justify-between shadow-sm">
                  <div>
                    <div className="flex items-center gap-2 mb-1.5">
                      <Trash2 className="w-4 h-4 text-[#FF9500]" />
                      <h5 className="text-[13px] font-bold text-black dark:text-white">Purge Sample Demo Data</h5>
                    </div>
                    <p className="text-xs text-[#6E6E73] dark:text-[#8E8E93] leading-snug">
                      Clears indexed sample records. Original files and built-in demo examples remain.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={resetLoading}
                    onClick={() => handleReset('DEMO_ONLY')}
                    className="w-full text-[#FF9500] hover:text-[#FF9500] border-[#FF9500]/30"
                  >
                    Clear Sample Data Only
                  </Button>
                </div>

                <div className="p-5 rounded-[18px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] space-y-3 flex flex-col justify-between shadow-sm">
                  <div>
                    <div className="flex items-center gap-2 mb-1.5">
                      <RefreshCw className="w-4 h-4 text-[#FF3B30]" />
                      <h5 className="text-[13px] font-bold text-black dark:text-white">Reset indexes and tasks</h5>
                    </div>
                    <p className="text-xs text-[#6E6E73] dark:text-[#8E8E93] leading-snug">
                      Clears indexed knowledge, tasks, decisions and company setup. Profiles, chats, original files and recordings remain.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={resetLoading}
                    onClick={() => handleReset('ALL')}
                    className="w-full text-[#FF3B30] hover:text-[#FF3B30] border-[#FF3B30]/30"
                  >
                    Reset indexes and tasks
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-black/[0.08] dark:border-white/[0.08] bg-[#F5F5F7]/80 dark:bg-[#2C2C2E]/60 shrink-0 flex items-center justify-between text-xs">
          <span className="text-[#8E8E93] font-mono">
            {window.location.host} · Local workspace
          </span>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
};
