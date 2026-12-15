import {Mark} from '../primitives/Mark';
import React, { useState, useRef, useEffect } from 'react';
import { WorkspaceId, UserRole, UserProfile, UserDTO } from '../../types/contracts';
import { WorkspaceDomain, WORKSPACE_DOMAINS, ROLE_WORKSPACES } from '../../state/useSessionStore';
import { SegmentedControl } from '../primitives/SegmentedControl';
import {
  PanelLeftClose, PanelLeftOpen, Shield,
  CheckSquare,
  Moon,
  Sun,
  ChevronDown,
  Layers,
  Phone,
  Compass,
  MessageSquare,
  Scale,
  Cpu,
  Search,
  Sliders,
  Mic,
  LogOut,
  ExternalLink,
  User,
  Sparkles,
} from 'lucide-react';

interface TopBarProps {
  currentWorkspace: WorkspaceId;
  onSelectWorkspace: (ws: WorkspaceId) => void;
  openActionHubCount: number;
  onToggleActionHub: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
  onOpenVoiceMemo: () => void;
  onOpenOnboarding: () => void;
  onGoToLanding: () => void;
  onOpenGenesis?: () => void;
  companyName?: string;
  currentRole: UserRole;
  profile: UserProfile;
  activeDomain: WorkspaceDomain;
  onSwitchRole?: (role: UserRole) => void;
  onSelectRole?: (role: UserRole) => void;
  onSelectUser?: (user: UserProfile) => void;
  onLogout: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  currentWorkspace,
  onSelectWorkspace,
  openActionHubCount,
  onToggleActionHub,
  onOpenCommandPalette,
  onOpenSettings,
  onOpenVoiceMemo,
  onOpenOnboarding,
  onGoToLanding,
  onOpenGenesis,
  companyName,
  currentRole,
  profile,
  activeDomain,
  onSwitchRole,
  onSelectRole,
  onSelectUser,
  onLogout,
  theme,
  onToggleTheme,
}) => {
  const [profileOpen, setProfileOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [compact,setCompact]=useState(()=>localStorage.getItem('tars:navigation')==='compact');
  useEffect(()=>{
    localStorage.setItem('tars:navigation',compact?'compact':'full');
  },[compact]);
  useEffect(()=>{
    const shortcut=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.code==='Backslash'&&window.innerWidth>=768&&!document.querySelector('[aria-modal=true]')){
        e.preventDefault();
        setCompact(v=>!v);
      }
    };
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[]);

  // Close profile dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const escape = (e:KeyboardEvent) => { if (e.key==='Escape') {
      setProfileOpen(false);
      dropdownRef.current?.querySelector('button')?.focus();
    }};
    if (profileOpen) {
      document.addEventListener('keydown',escape);
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {document.removeEventListener('mousedown', handleClickOutside);document.removeEventListener('keydown',escape);};
  }, [profileOpen]);

  const allWorkspaceOptions: Record<WorkspaceId, { value: WorkspaceId; label: string; icon: React.ReactNode }> = {
    knowledge:    { value: 'knowledge',    label: 'Knowledge',    icon: <Layers className="w-3.5 h-3.5" /> },
    calls:        { value: 'calls',        label: 'Calls',        icon: <Phone className="w-3.5 h-3.5" /> },
    decisions:    { value: 'decisions',    label: 'Decisions',    icon: <Scale className="w-3.5 h-3.5" /> },
    architecture: { value: 'architecture', label: 'Architecture', icon: <Cpu className="w-3.5 h-3.5" /> },
    thinktank:    { value: 'thinktank',   label: 'Discussions',  icon: <MessageSquare className="w-3.5 h-3.5" /> },
    onboarding:   { value: 'onboarding',  label: 'Onboarding',   icon: <Compass className="w-3.5 h-3.5" /> },
  };

  const allowedWorkspaces = ROLE_WORKSPACES[currentRole] || ['knowledge', 'calls', 'decisions', 'architecture', 'thinktank', 'onboarding'];
  const filteredOptions = allowedWorkspaces
    .map((wsId) => allWorkspaceOptions[wsId])
    .filter(Boolean);

  function selectProfileAction(action: () => void) {
    dropdownRef.current?.querySelector<HTMLButtonElement>('.tool-profile')?.focus();
    setProfileOpen(false);
    action();
  }

  const roleLabel = profile.role === 'FOUNDER' ? 'Founder & CEO' : `${profile.role} · ${profile.department}`;

  return (
    <header className="app-top" data-compact={compact}>

      <button className="brand-link" onClick={onGoToLanding} aria-label="TARS overview" title="Return to Overview"><Mark/> <span>TARS</span></button>
      <div className="org">
        <span title={companyName}>{companyName||'Local workspace'}</span>
        {onOpenGenesis && <button onClick={onOpenGenesis} title="Edit workspace setup" aria-label="Edit workspace setup"><ChevronDown size={14}/></button>}
      </div>
      {/* Center: Workspace nav */}
      <div className="app-tabs">
        <div className="rail-title"><span className="section-label">Workspace</span>
          <button className="rail-toggle" aria-expanded={!compact} aria-label={compact?'Expand navigation':'Collapse navigation'}
            title={(compact?'Expand':'Collapse')+' navigation ('+(navigator.platform.includes('Mac')?'⌘':'Ctrl')+' + ＼)'}
            onClick={()=>setCompact(v=>!v)}>{compact?<PanelLeftOpen size={17}/>:<PanelLeftClose size={17}/>}</button>
        </div>
        <SegmentedControl
          navigation
          size="sm"
          options={filteredOptions}
          value={currentWorkspace}
          onChange={onSelectWorkspace}
        />
        <div id="rail-history" />
      </div>

      {/* Trailing: Controls */}
      <div className="top-tools">

        {/* Search / Command Palette */}
        <button
          onClick={onOpenCommandPalette}
          className="tool-button tool-search"
          title="Search" aria-label="Open workspace search"
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search aria-hidden="true" />
          <span className="tool-label">Search</span>
        </button>

        <div className="tools-strip" role="group" aria-label="Workspace tools">
        {/* Voice memo */}
        <button
          onClick={onOpenVoiceMemo}
          className="tool-button phone-tool"
          title="Record Voice Memo" aria-label="Record Voice Memo"
        >
          <Mic aria-hidden="true" /><span className="tool-label">Memo</span>
        </button>

        {/* Action items */}
        <button
          onClick={onToggleActionHub}
          className="tool-button tool-tasks"
          title="Action Hub" aria-label={`Tasks${openActionHubCount ? `, ${openActionHubCount} open` : ''}`}
        >
          <CheckSquare className="w-3.5 h-3.5" />
          <span className="tool-label">Tasks</span>
          {openActionHubCount > 0 && (
            <span className="tool-count">
              {openActionHubCount > 99 ? '99+' : openActionHubCount}
            </span>
          )}
        </button>

        {/* Company Setup direct button */}
        <button
          onClick={onOpenSettings}
          className="tool-button phone-tool"
          title="Company Setup & Preferences" aria-label="Company Setup & Preferences"
        >
          <Sliders aria-hidden="true" /><span className="tool-label">Settings</span>
        </button>

        </div>
        {/* Profile dropdown */}
        <div className="profile-control" ref={dropdownRef}>
          <button
            aria-label="Profile menu" aria-expanded={profileOpen} onClick={() => setProfileOpen((prev) => !prev)}
            className="tool-button tool-profile"
          >
            <div className="tool-monogram" aria-hidden="true">
              {profile.name.charAt(0)}
            </div>
            <span className="tool-label">
              {profile.name.split(' ')[0]}
            </span>
            <ChevronDown className={`w-3 h-3 text-[#8E8E93] transition-transform duration-200 ${profileOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* Profile dropdown panel */}
          {profileOpen && (
            <div className="profile-list absolute right-0 top-full mt-1.5 w-60 z-50 animate-apple-in">
              <div className="workspace-profile-panel">

                {/* User card */}
                <div className="workspace-profile-account p-3.5">
                  <div className="flex items-center gap-3">
                    <div className="workspace-profile-avatar w-9 h-9 flex items-center justify-center text-sm font-bold shrink-0">
                      {profile.name.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-black dark:text-white truncate leading-tight">
                        {profile.name}
                      </div>
                      <div className="text-[11px] text-[#6E6E73] dark:text-[#8E8E93] truncate mt-0.5">
                        {roleLabel}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between px-1 text-[11px] text-[#6E6E73] dark:text-[#8E8E93]">
                    <span>Clearance</span>
                    <span className="font-medium text-[#3C3C43] dark:text-[#EBEBF5]">
                      {profile.clearance === 'EXECUTIVE_ONLY' ? 'Executive (Level 3)' : 'Team (Level 2)'}
                    </span>
                  </div>
                </div>


                {/* Menu items */}
                <div className="p-1.5 space-y-0.5">
                  {onOpenGenesis && (
                    <button
                      onClick={() => { onOpenGenesis(); setProfileOpen(false); }}
                      className="w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-[10px] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition-colors group"
                    >
                      <div className="w-7 h-7 rounded-[8px] bg-[#0071E3]/10 text-[#0071E3] dark:text-[#0A84FF] flex items-center justify-center shrink-0">
                        <Mark/>
                      </div>
                      <div>
                        <div className="text-[12px] font-medium text-black dark:text-white flex items-center gap-1.5">
                          <span>Workspace setup</span>
                          
                        </div>
                        <div className="text-[11px] text-[#6E6E73] dark:text-[#8E8E93]">Company profile and policies</div>
                      </div>
                    </button>
                  )}

                  <button
                    onClick={() => { onOpenOnboarding(); setProfileOpen(false); }}
                    className="w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-[10px] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition-colors group"
                  >
                    <div className="w-7 h-7 rounded-[8px] bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center shrink-0 text-[#3C3C43] dark:text-[#EBEBF5]">
                      <Compass className="w-3.5 h-3.5" />
                    </div>

                    <div>
                      <div className="text-[12px] font-medium text-black dark:text-white">Role guide</div>
                      <div className="text-[11px] text-[#6E6E73] dark:text-[#8E8E93]">The first four days</div>
                    </div>
                  </button>

                  <button
                    onClick={() => selectProfileAction(onOpenSettings)}
                    className="w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-[10px] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition-colors"
                  >
                    <div className="w-7 h-7 rounded-[8px] bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center shrink-0 text-[#3C3C43] dark:text-[#EBEBF5]">
                      <Sliders className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <div className="text-[12px] font-medium text-black dark:text-white">Settings</div>
                      <div className="text-[11px] text-[#6E6E73] dark:text-[#8E8E93]">Services and preferences</div>
                    </div>
                  </button>
                </div>

                {/* Divider */}
                <div className="mx-3 border-t border-black/[0.07] dark:border-white/[0.07]" />

                <div className="desktop-profile-tools">
                  <button type="button" title="Record Voice Memo" onClick={() => selectProfileAction(onOpenVoiceMemo)}>
                    <Mic size={15}/> Voice memo
                  </button>
                  <button type="button" aria-label="Toggle theme" onClick={() => selectProfileAction(onToggleTheme)}>
                    {theme === 'light' ? <Moon size={15}/> : <Sun size={15}/>}
                    {theme === 'light' ? 'Dark mode' : 'Light mode'}
                  </button>
                </div>

                {/* Footer actions */}
                <div className="p-1.5 space-y-0.5">
                  <button
                    onClick={() => { onGoToLanding(); setProfileOpen(false); }}
                    className="w-full text-left flex items-center gap-2 px-3 py-2 rounded-[10px] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition-colors text-[12px] text-[#6E6E73] dark:text-[#8E8E93] hover:text-black dark:hover:text-white"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Product Overview</span>
                  </button>

                  <button
                    onClick={() => { onLogout(); setProfileOpen(false); }}
                    className="w-full text-left flex items-center gap-2 px-3 py-2 rounded-[10px] hover:bg-[#FF453A]/[0.08] dark:hover:bg-[#FF453A]/[0.10] transition-colors text-[12px] text-[#C0392B] dark:text-[#FF453A]"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Theme toggle */}
        <button
          onClick={onToggleTheme}
          className="tool-button tool-theme phone-tool"
          title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
          aria-label="Toggle theme"
        >
          {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
        </button>
      </div>
    </header>
  );
};
