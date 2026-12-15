import React, { useState, useEffect, useRef } from 'react';
import { Mark } from './components/primitives/Mark';
import { AppShell } from './components/layout/AppShell';
import { WorkspaceTransition } from './components/layout/WorkspaceTransition';
import { LandingPage } from './components/landing/LandingPage';
const AuthModal = React.lazy(() => import('./components/auth/AuthModal').then(m => ({ default: m.AuthModal })));
const ClearanceGateModal = React.lazy(() => import('./components/layout/ClearanceGateModal').then(m => ({ default: m.ClearanceGateModal })));
const RoleOnboardingModal = React.lazy(() => import('./components/layout/RoleOnboardingModal').then(m => ({ default: m.RoleOnboardingModal })));
const KnowledgeWorkspace = React.lazy(() => import('./components/workspaces/KnowledgeWorkspace').then(m => ({ default: m.KnowledgeWorkspace })));
const CallStudioWorkspace = React.lazy(() => import('./components/workspaces/CallStudioWorkspace').then(m => ({ default: m.CallStudioWorkspace })));
const OnboardingWorkspace = React.lazy(() => import('./components/workspaces/OnboardingWorkspace').then(m => ({ default: m.OnboardingWorkspace })));
const ThinkTankWorkspace = React.lazy(() => import('./components/workspaces/ThinkTankWorkspace').then(m => ({ default: m.ThinkTankWorkspace })));
const DecisionsWorkspace = React.lazy(() => import('./components/workspaces/DecisionsWorkspace').then(m => ({ default: m.DecisionsWorkspace })));
const ArchitectureWorkspace = React.lazy(() => import('./components/workspaces/ArchitectureWorkspace').then(m => ({ default: m.ArchitectureWorkspace })));
const ActionHubDrawer = React.lazy(() => import('./components/actions/ActionHubDrawer').then(m => ({ default: m.ActionHubDrawer })));
const CitationDrawer = React.lazy(() => import('./components/provenance/CitationDrawer').then(m => ({ default: m.CitationDrawer })));
const CommandPalette = React.lazy(() => import('./components/layout/CommandPalette').then(m => ({ default: m.CommandPalette })));
const SettingsModal = React.lazy(() => import('./components/layout/SettingsModal').then(m => ({ default: m.SettingsModal })));
const VoiceMemoModal = React.lazy(() => import('./components/layout/VoiceMemoModal').then(m => ({ default: m.VoiceMemoModal })));
const GenesisOnboardingWizard = React.lazy(() => import('./components/onboarding/GenesisOnboardingWizard').then(m => ({ default: m.GenesisOnboardingWizard })));
const CursorConfigModal = React.lazy(() => import('./components/layout/CursorConfigModal').then(m => ({ default: m.CursorConfigModal })));
import { useSessionStore, WORKSPACE_DOMAINS } from './state/useSessionStore';
import { useThemeStore } from './state/useThemeStore';
import { useNavigationStore } from './state/useNavigationStore';
import { ActionItemDTO, ActionItemUpdate, WorkspaceId, CompanyProfile } from './types/contracts';
import { api } from './services/client';
import { realtimeBus } from './services/realtime';
import { TaskUpdateConflict } from './services/taskUpdateConflict';


function OnDemand({open, children}:{open:boolean;children:React.ReactNode}) {
  const [loaded,setLoaded]=useState(false);
  useEffect(()=>{if(open)setLoaded(true)},[open]);
  if(!open&&!loaded)return null;
  return <React.Suspense fallback={<div role="status" className="opening-tool"><Mark busy/> Opening…</div>}>{children}</React.Suspense>;
}

export function App() {
  const {
    isAuthenticated,
    login,
    logout,
    profile,
    currentRole,
    setRole,
    activeDomain,
    switchDomain,
    availableRoles,
    availableDomains,
    canAccessWorkspace,
    setOnboardingCompleted,
  } = useSessionStore();

  const { theme, toggleTheme } = useThemeStore();
  const {
    workspace,
    setWorkspace,
    actionHubOpen,
    setActionHubOpen,
    citationState,
    openCitation,
    closeCitation,
    activeCallId,
    setActiveCallId,
    callSource,
    setCallSource,
    activeDecisionId,
    setActiveDecisionId,
    activeFindingId,
    setActiveFindingId,
    decisionDraft,
    setDecisionDraft,
    openDecisionDraft,
    navigateToSource,
  } = useNavigationStore();

  const [showLanding, setShowLanding] = useState(!isAuthenticated);
  const [hosted, setHosted] = useState(false);
  const [localSignIn, setLocalSignIn] = useState(false);
  const [installationAdmin, setInstallationAdmin] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/account', { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(account => {
        if (controller.signal.aborted) return;
        setHosted(account?.mode === 'hosted');
        setLocalSignIn(account?.local_sign_in === true);
        setInstallationAdmin(account?.mode !== 'hosted' || account.installation_admin === true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const [appVisible, setAppVisible] = useState(isAuthenticated);
  const [landingVisible, setLandingVisible] = useState(!isAuthenticated);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [roleOnboardingOpen, setRoleOnboardingOpen] = useState(false);
  const [clearanceGateState, setClearanceGateState] = useState<{
    open: boolean;
    targetWorkspaceName: string;
    requiredClearance: string;
  }>({
    open: false,
    targetWorkspaceName: '',
    requiredClearance: 'EXECUTIVE_ONLY',
  });

  const transitionToApp = () => {
    // Apple-style: brief dissolve before revealing the workspace shell
    setLandingVisible(false);
    setTimeout(() => {
      setShowLanding(false);
      setAppVisible(true);
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 135);
  };

  const transitionToLanding = () => {
    setAppVisible(false);
    setTimeout(() => {
      setShowLanding(true);
      setLandingVisible(true);
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 135);
  };

  const [actionItems, setActionItems] = useState<ActionItemDTO[]>([]);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [selectedDoc, selectDoc] = useState<string | null>(null);
  const [documentExcerpt, setDocumentExcerpt] = useState<string>();
  const [discussionSource, setDiscussionSource] = useState<{ channelId: string; messageId?: string; excerpt?: string } | null>(null);
  const [tasksFailed, setTasksFailed] = useState(false);
  const [tasksReady, setTasksReady] = useState(false);
  const taskRead = useRef(0);
  const taskSession = useRef(0);
  const refreshTasks = async () => {
    const read = ++taskRead.current;
    try {
      const items = await api.getActionItems();
      if (read === taskRead.current) { setActionItems(items); setTasksFailed(false); setTasksReady(true); }
    } catch {
      if (read === taskRead.current) setTasksFailed(true);
    }
  };
  const applyTaskChange = (session: number, change: (items: ActionItemDTO[]) => ActionItemDTO[]) => {
    if (session !== taskSession.current) return;
    setActionItems(change);
    void refreshTasks();
  };
  const [selectedTask, selectTask] = useState<string | null>(null);
  const [taskDecision, setTaskDecision] = useState<{ id: string; title: string } | null>(null);
  const openTask = (id: string) => {
    setTaskDecision(null);
    selectTask(id);
    setActionHubOpen(true);
  };
  useEffect(() => {
    if (showLanding || !isAuthenticated) return;
    const shortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!commandPaletteOpen && !document.querySelector('[aria-modal=true]')) setCommandPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [showLanding, isAuthenticated, commandPaletteOpen]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceMemoOpen, setVoiceMemoOpen] = useState(false);
  const [genesisWizardOpen, setGenesisWizardOpen] = useState(false);
  const [cursorModalOpen, setCursorModalOpen] = useState(false);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    const targetComp = profile?.company_name || profile?.company_id || undefined;
    let current = true;
    setActionItems([]);
    setTasksReady(false);
    setTasksFailed(false);
    void refreshTasks();
    const unsubscribe = realtimeBus.subscribe(event => {
      if (event.event === 'ACTION_ITEM_MUTATION' || event.event === 'CONNECTED') void refreshTasks();
    });
    api.getCompanyProfile(targetComp).then((prof) => {
      if (!current) return;
      if (prof && prof.company_name) {
        if (profile?.company_name && prof.company_name.toLowerCase().trim() !== profile.company_name.toLowerCase().trim()) {
          setCompanyProfile(null);
          return;
        }
        setCompanyProfile(prof);
      } else {
        setCompanyProfile(null);
        // If company_profile is unbloomed or empty for this company, check genesis completion
        const companyKey = profile?.company_name
          ? `tars_genesis_completed_${profile.company_name.toLowerCase().trim().replace(/\s+/g, '_')}`
          : 'tars_genesis_completed';
        const completed = localStorage.getItem(companyKey);
        if (!completed && profile?.company_id !== 'CMP-GENESIS-01') {
          setGenesisWizardOpen(true);
        }
      }
    });
    return () => {
      current = false;
      taskSession.current++;
      taskRead.current++;
      unsubscribe();
    };
  }, [isAuthenticated, profile?.id, profile?.company_name, profile?.company_id]);

  // Clear companyProfile when logging out or switching away
  useEffect(() => {
    if (!isAuthenticated) setCompanyProfile(null);
  }, [isAuthenticated]);



  // Update landing view state if authentication status changes
  useEffect(() => {
    if (!isAuthenticated) {
      transitionToLanding();
    }
  }, [isAuthenticated]);

  // When domain changes, update active domain
  const handleDomainChange = (domainId: typeof activeDomain) => {
    switchDomain(domainId);
  };

  useEffect(() => {
    if (isAuthenticated && !canAccessWorkspace(workspace).allowed) setWorkspace('knowledge');
  }, [currentRole, isAuthenticated, workspace]);

  // Safe workspace selection with Clearance Gates (Workspace Isolation)
  const handleSelectWorkspace = (targetWs: WorkspaceId) => {
    const access = canAccessWorkspace(targetWs);
    if (!access.allowed) {
      const names: Record<WorkspaceId, string> = {
        decisions: 'Strategic Decision Registry & Simulation',
        architecture: 'Tech & Architecture Cortex',
        calls: 'Client Call Intelligence Studio',
        knowledge: 'Universal Knowledge Base',
        thinktank: 'Collaborative Think Tank',
        onboarding: 'Role Onboarding Flight Plan',
      };
      const clearanceReq: Record<WorkspaceId, string> = {
        decisions: 'EXECUTIVE_ONLY (Level 3 Clearance)',
        architecture: 'TECHNICAL_ENGINEERING (Level 2 Clearance)',
        calls: 'COMMERCIAL_PRODUCT (Level 2 Clearance)',
        knowledge: 'ALL_TEAM',
        thinktank: 'ALL_TEAM',
        onboarding: 'ALL_TEAM',
      };
      setClearanceGateState({
        open: true,
        targetWorkspaceName: names[targetWs] || targetWs,
        requiredClearance: clearanceReq[targetWs] || 'Restricted Role Clearance',
      });
      return;
    }
    setWorkspace(targetWs);
  };

  const handleUpdateTask = async (id: string, changes: ActionItemUpdate) => {
    const session = taskSession.current;
    const updated = await api.updateActionItem(id, changes);
    const changed = {
      ...(changes.owner !== undefined ? { owner: updated.owner } : {}),
      ...(changes.deadline !== undefined ? { deadline: updated.deadline } : {}),
      ...(changes.status !== undefined ? { status: updated.status } : {}),
    };
    applyTaskChange(session, prev => prev.map(item => item.id === id ? { ...item, ...changed } : item));
    return updated;
  };

  const handleStatusChange = async (id: string, newStatus: ActionItemDTO['status']) => {
    const task = actionItems.find(item => item.id === id);
    if (!task) return;
    try {
      await handleUpdateTask(id, { status: newStatus, expected: { status: task.status } });
    } catch (err) {
      if (err instanceof TaskUpdateConflict) {
        void refreshTasks();
        window.alert('Someone already changed this task’s status. Check the latest status and try again.');
      } else {
        window.alert('Unable to update this task. Check the gateway and retry.');
      }
    }
  };

  const handleCreateTask = async (task: Omit<ActionItemDTO, 'id'>) => {
    const session = taskSession.current;
    const newItem = await api.createActionItem(task);
    applyTaskChange(session, prev => [newItem, ...prev.filter(item => item.id !== newItem.id)]);
  };

  const handleMemoRecorded = async (title: string, durationSec: number, transcript: string, callId: string) => {
    try {
      const desc = transcript && transcript.trim().length > 0
        ? `Voice Memo (${durationSec}s): "${transcript.slice(0, 120)}${transcript.length > 120 ? '...' : ''}"`
        : `Review recorded founder voice debrief (${durationSec}s)`;

      await handleCreateTask({
        description: desc,
        owner: profile.name,
        deadline: Date.now() + 1 * 86400000,
        status: 'OPEN',
        source_type: 'CALL',
        source_id: callId,
        source_offset: 'Just now',
      });
    } catch (err) {
      throw err;
    }
  };

  useEffect(()=>{
    const titles={knowledge:'Knowledge',calls:'Calls',decisions:'Decisions',architecture:'Architecture',thinktank:'Discussions',onboarding:'Onboarding'};
    document.title=showLanding?'TARS — Team workspace':titles[workspace]+' · TARS';
  }, [workspace,showLanding]);

  const openTasksCount = actionItems.filter((i) => i.status !== 'DONE').length;

  // Render Landing Page if requested or unauthenticated
  if (showLanding) {
    return (
      <div
        className={`transition-opacity duration-150 ease-in-out ${landingVisible ? 'opacity-100' : 'opacity-0'}`}
        style={{ willChange: 'opacity' }}
      >
        <LandingPage
          hosted={hosted}
          onOpenAuth={(mode = 'signin') => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
          onLaunchDemo={() => {
            setGenesisWizardOpen(false);
            login('FOUNDER', true);
            setWorkspace('knowledge');
            transitionToApp();
          }}
          theme={theme}
          onToggleTheme={toggleTheme}
        />

        <OnDemand open={authModalOpen}>
      <AuthModal
          isOpen={authModalOpen}
          hosted={hosted}
          onClose={() => setAuthModalOpen(false)}
          onLogin={(roleOrProfile, isNewUser) => {
            login(roleOrProfile);
            setWorkspace('knowledge');
            transitionToApp();
            if (isNewUser) {
              const compName = typeof roleOrProfile === 'object' && roleOrProfile.company_name
                ? roleOrProfile.company_name
                : null;
              const companyKey = compName
                ? `tars_genesis_completed_${compName.toLowerCase().trim().replace(/\s+/g, '_')}`
                : null;
              if (companyKey) {
                localStorage.removeItem(companyKey);
              }
              localStorage.removeItem('tars_genesis_completed');
              if (compName) {
                setCompanyProfile({
                  id: (typeof roleOrProfile === 'object' && roleOrProfile.company_id) || `CMP-${Date.now()}`,
                  company_name: compName,
                  industry: 'B2B SaaS',
                  stage: 'Seed',
                  team_size: '1–5',
                  runway_months: 18,
                  one_liner: `${compName} sovereign intelligence workspace.`,
                  enterprise_policy: 'REJECT_CUSTOM_FORKS',
                  pricing_model: 'USAGE_BASED',
                  tars_tone: 'CONCISE_EXECUTIVE',
                });
              }
              setActionItems([]);
              setTasksReady(false);
              setGenesisWizardOpen(true);
            }
          }}
          initialMode={authModalMode}
        />
      </OnDemand>
      </div>
    );
  }

  return (
    <div
      className={`h-screen overflow-hidden transition-opacity duration-200 ease-in-out ${appVisible ? 'opacity-100' : 'opacity-0'}`}
      style={{ willChange: 'opacity' }}
    >
    <AppShell
      currentWorkspace={workspace}
      onSelectWorkspace={handleSelectWorkspace}
      openActionHubCount={openTasksCount}
      onToggleActionHub={() => setActionHubOpen(true)}
      onOpenCommandPalette={() => setCommandPaletteOpen(true)}
      onOpenSettings={() => setSettingsOpen(true)}
      onOpenVoiceMemo={() => setVoiceMemoOpen(true)}
      onOpenOnboarding={() => setRoleOnboardingOpen(true)}
      onGoToLanding={() => transitionToLanding()}
      onOpenGenesis={() => setGenesisWizardOpen(true)}
      companyName={companyProfile?.company_name || profile.company_name}
      currentRole={currentRole}
      profile={profile}
      activeDomain={activeDomain}
      onSwitchRole={setRole}
      onSelectRole={setRole}
      onSelectUser={(u) => {
        login(u);
      }}
      onLogout={() => {
        setGenesisWizardOpen(false);
        setCompanyProfile(null);
        setActionHubOpen(false);
        closeCitation();
        logout();
        if (localSignIn) {
          const signOut = document.createElement('form');
          signOut.method = 'POST';
          signOut.action = '/lan/sign-out';
          document.body.append(signOut);
          signOut.submit();
        } else if (hosted) window.location.assign('/cdn-cgi/access/logout');
        else transitionToLanding();
      }}
      theme={theme}
      onToggleTheme={toggleTheme}

    >
      <WorkspaceTransition key={workspace}>
      <div key={JSON.stringify([workspace, profile.id, profile.name, profile.company_id, currentRole])} className={`${workspace === 'knowledge' ? 'h-full flex flex-col flex-1 min-h-0 overflow-hidden' : ''}`}>
        {workspace === 'knowledge' && (
          <KnowledgeWorkspace selectedDoc={selectedDoc} documentExcerpt={documentExcerpt} onDocOpened={() => { selectDoc(null); setDocumentExcerpt(undefined); }}
            onOpenCitation={openCitation}
            userRole={currentRole}
            clearance={profile.clearance}
          />
        )}

        {workspace === 'calls' && (
          <CallStudioWorkspace
            activeCallId={activeCallId}
            callSource={callSource}
            onCallSourceOpened={() => setCallSource(null)}
            onSelectCall={setActiveCallId}
            actionItems={actionItems}
            tasksReady={tasksReady && !tasksFailed}
            onOpenTask={openTask}
            onRefreshActions={() => refreshTasks()}
            onPromoteDecision={canAccessWorkspace('decisions').allowed ? openDecisionDraft : undefined}
            onOpenDecision={canAccessWorkspace('decisions').allowed
              ? id => navigateToSource('DECISION', id) : undefined}
          />
        )}

        {workspace === 'onboarding' && (
          <OnboardingWorkspace
            userRole={currentRole}
            companyProfile={companyProfile}
            onOpenGenesis={() => setGenesisWizardOpen(true)}
            onOpenCitation={openCitation}
          />
        )}

        {workspace === 'thinktank' && (
          <ThinkTankWorkspace
            discussionSource={discussionSource}
            onDiscussionSourceOpened={() => setDiscussionSource(null)}
            currentUserName={profile?.name || 'User'}
            currentUserRole={currentRole || 'FOUNDER'}
            onNavigateDecision={(decId) => {
              setActiveDecisionId(decId);
              handleSelectWorkspace('decisions');
            }}
            onPromoteDecision={openDecisionDraft}
          />
        )}

        {workspace === 'decisions' && (
          <DecisionsWorkspace
            activeDecisionId={activeDecisionId}
            onSelectDecision={setActiveDecisionId}
            companyName={profile?.company_name}
            actionItems={actionItems}
            onAddFollowUp={decision => {
              selectTask(null);
              setTaskDecision(decision);
              setActionHubOpen(true);
            }}
            onOpenFollowUp={openTask}
            decisionDraft={decisionDraft}
            onClearDecisionDraft={() => setDecisionDraft(null)}
            onNavigateSource={(type, id, offset, excerpt) => {
              const kind = type.toUpperCase();
              const isCall = kind === 'CALL' || kind === 'CLIENT_CALL';
              const destination = kind === 'DOC' ? 'knowledge' : kind === 'THINK_TANK' ? 'thinktank' : isCall ? 'calls' : undefined;
              if (destination && !canAccessWorkspace(destination).allowed) {
                handleSelectWorkspace(destination);
                return;
              }
              if (kind === 'DOC') {
                setDocumentExcerpt(excerpt);
                selectDoc(id);
              }
              if (kind === 'THINK_TANK') setDiscussionSource({ channelId: id, messageId: offset, excerpt });
              navigateToSource(kind, id, offset);
              if (isCall && offset) setCallSource({ id, offset, excerpt });
            }}
          />
        )}

        {workspace === 'architecture' && (
          <ArchitectureWorkspace
            activeFindingId={activeFindingId}
            onSelectFinding={setActiveFindingId}
            onOpenCursorConfig={hosted ? undefined : () => setCursorModalOpen(true)}
          />
        )}
      </div>

      </WorkspaceTransition>

      {/* Global Unified Action Hub Drawer */}
      {tasksFailed && <div role="alert" className="fixed bottom-20 left-4 z-[100] rounded-xl bg-red-800 text-white p-3 text-sm">
        Tasks could not be refreshed. <button className="underline" onClick={() => refreshTasks()}>Retry</button>
      </div>}
      <OnDemand open={actionHubOpen}>
      <ActionHubDrawer
        key={profile.id}
        selectedTask={selectedTask} isOpen={actionHubOpen}
        taskDecision={taskDecision}
        onCancelDecisionDraft={() => setTaskDecision(null)}
        onClose={() => { setActionHubOpen(false); selectTask(null); setTaskDecision(null); }}
        actionItems={actionItems}
        tasksReady={tasksReady && !tasksFailed}
        currentUser={profile}
        onStatusChange={handleStatusChange}
        onUpdateTask={handleUpdateTask}
        onSelectTask={openTask}
        onReviewCommitment={(id, index, text, inspectOnly) => {
          setTaskDecision(null);
          if (!canAccessWorkspace('calls').allowed) {
            setActionHubOpen(false);
            handleSelectWorkspace('calls');
            return;
          }
          navigateToSource('CALL', id);
          setCallSource({ id, commitment: { index, text, inspectOnly } });
        }}
        onNavigateSource={(type, id, offset) => {
          setTaskDecision(null);
          const destination = ({CALL:'calls', CLIENT_CALL:'calls', DECISION:'decisions', ARCHITECTURE:'architecture', CHAT:'thinktank'} as Record<string,WorkspaceId>)[type];
          if (destination && !canAccessWorkspace(destination).allowed) {
            setActionHubOpen(false);
            handleSelectWorkspace(destination);
          } else navigateToSource(type === 'CLIENT_CALL' ? 'CALL' : type, id, offset);
        }}
        onAddItem={async task => {
          await handleCreateTask(task);
          setTaskDecision(null);
        }}
        onDeleteItem={async id => {
          if (!window.confirm('Delete this task permanently?')) return;
          const session = taskSession.current;
          try {
            await api.deleteActionItem(id);
            applyTaskChange(session, items => items.filter(item => item.id !== id));
          } catch {
            window.alert('Unable to delete this task. Check the gateway and retry.');
          }
        }}
      />
      </OnDemand>

      {/* Global Citation / Provenance Drawer */}
      <OnDemand open={citationState.open}>
      <CitationDrawer
        isOpen={citationState.open}
        onClose={closeCitation}
        citation={citationState.citation}
        onPromoteDecision={openDecisionDraft}
      />
      </OnDemand>

      {/* Global Command Palette (⌘K) */}
      <OnDemand open={commandPaletteOpen}>
      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigateWorkspace={handleSelectWorkspace}
        onOpenActionHub={() => setActionHubOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenMemo={() => setVoiceMemoOpen(true)}
        onOpenGenesis={() => setGenesisWizardOpen(true)}
        onSelectDecision={setActiveDecisionId}
        onSelectDocument={selectDoc}
        onSelectCall={setActiveCallId}
        onSelectTask={openTask}
      />
      </OnDemand>

      {/* Host Settings & Genesis Cold Start Modal */}
      <OnDemand open={settingsOpen}>
      <SettingsModal key={JSON.stringify([profile.id, profile.name, currentRole])}
        isOpen={settingsOpen}
        canManageInstallation={installationAdmin}
        onClose={() => setSettingsOpen(false)}
        onOpenGenesis={() => setGenesisWizardOpen(true)}
      />
      </OnDemand>

      {/* 1-Click Cursor MCP Configuration Exporter Modal */}
      <OnDemand open={cursorModalOpen}>
      <CursorConfigModal
        isOpen={cursorModalOpen}
        onClose={() => setCursorModalOpen(false)}
      />
      </OnDemand>

      {/* Mobile Voice Memo (/memo) Modal */}
      <OnDemand open={voiceMemoOpen}>
      <VoiceMemoModal
        isOpen={voiceMemoOpen}
        onClose={() => setVoiceMemoOpen(false)}
        onMemoRecorded={handleMemoRecorded}
      />
      </OnDemand>

      {/* Role-Adaptive Onboarding Modal (Shifted to Profile Options) */}
      <OnDemand open={roleOnboardingOpen}>
      <RoleOnboardingModal
        isOpen={roleOnboardingOpen}
        onClose={() => setRoleOnboardingOpen(false)}
        initialRole={currentRole}
        onOpenCitation={openCitation}
      />
      </OnDemand>

      {/* Sovereign Clearance Gate Modal */}
      <OnDemand open={clearanceGateState.open}>
      <ClearanceGateModal
        isOpen={clearanceGateState.open}
        onClose={() => setClearanceGateState((prev) => ({ ...prev, open: false }))}
        requiredClearance={clearanceGateState.requiredClearance}
        targetWorkspaceName={clearanceGateState.targetWorkspaceName}
        currentProfile={profile}
        onSwitchToFounder={() => {
          setRole('FOUNDER');
          setWorkspace('decisions');
        }}
      />
      </OnDemand>

      {/* TARS Genesis Onboarding Wizard (5-Step Sovereign Setup) */}
      <OnDemand open={genesisWizardOpen}>
      <GenesisOnboardingWizard key={JSON.stringify([profile.id, profile.name, genesisWizardOpen])}
        isOpen={genesisWizardOpen}
        onClose={() => setGenesisWizardOpen(false)}
        initialProfile={companyProfile}
        onComplete={(newProfile) => {
          const compName = newProfile?.company_name || profile?.company_name;
          const key = compName
            ? `tars_genesis_completed_${compName.toLowerCase().trim().replace(/\s+/g, '_')}`
            : 'tars_genesis_completed';
          localStorage.setItem(key, 'true');
          localStorage.setItem('tars_genesis_completed', 'true');
          const companyKey = `tars_company_onboarded_${newProfile.id || newProfile.company_name || 'default'}`;
          localStorage.setItem(companyKey, 'true');
          setOnboardingCompleted(true);
          setCompanyProfile(newProfile);
          setGenesisWizardOpen(false);
          // Completing the wizard must preserve the selected role.
          if (profile.email && newProfile.company_name !== profile.company_name) {
            api.createUser({
              name: profile.name, email: profile.email, role: profile.role,
              company_name: newProfile.company_name, company_id: newProfile.id,
            }).then(user => login(user)).catch(() => {
              window.alert('Company saved, but the profile link could not be updated. Please reopen setup.');
            });
          }

          // Refresh tasks with freshly configured role-based flight-plans
          void refreshTasks();
        }}
      />
      </OnDemand>
    </AppShell>
    </div>
  );
}


export default App;
