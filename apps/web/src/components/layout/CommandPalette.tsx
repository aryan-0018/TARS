import {useModal} from '../primitives/useModal';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  Layers,
  Phone,
  Compass,
  MessageSquare,
  Scale,
  Cpu,
  CheckSquare,
  Sliders,
  Mic,
  ArrowRight,
  Shield,
  X,
  Sparkles,
  FileText,
  Loader2,
} from 'lucide-react';
import { WorkspaceId } from '../../types/contracts';
import { commandPaletteApi, SearchResultGroup } from '../../services/commandPaletteApi';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateWorkspace: (ws: WorkspaceId) => void;
  onOpenActionHub: () => void;
  onOpenSettings: () => void;
  onOpenMemo: () => void;
  onOpenGenesis?: () => void;
  onSelectDecision?: (id: string) => void;
  onSelectCall: (id: string) => void;
  onSelectTask: (id: string) => void;
  onSelectDocument?: (id: string) => void;
}

interface PaletteActionItem {
  id: string;
  title: string;
  category: string;
  subtitle?: string;
  badge?: string;
  badgeColor?: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onNavigateWorkspace,
  onOpenActionHub,
  onOpenSettings,
  onOpenMemo,
  onOpenGenesis,
  onSelectDecision,
  onSelectCall, onSelectTask, onSelectDocument,
}) => {
  const [scope,setScope]=useState('All');
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [federatedGroups, setFederatedGroups] = useState<SearchResultGroup[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');setScope('All');
      setActiveIndex(0);
      setFederatedGroups([]);
      inputRef.current?.focus();
    }
  }, [isOpen]);

  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    setFederatedGroups([]);
    setIsLoading(isOpen && !!query.trim() && scope!=='Commands');
    if (!isOpen || !query.trim() || scope==='Commands') return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const groups = await commandPaletteApi.searchFederated(query, controller.signal);
        if (!controller.signal.aborted) {
          setFederatedGroups(groups);
          setActiveIndex(0);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, 160);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, isOpen,scope]);

  useEffect(() => {
    if (isOpen) document.querySelector('[data-current-command="true"]')?.scrollIntoView({block:'nearest'});
  }, [activeIndex,isOpen,scope,query,isLoading]);

  const quickActions: PaletteActionItem[] = [
    {
      id: 'genesis-wizard',
      title: 'Set up workspace',
      category: 'Genesis',
      subtitle: 'Set up company details and onboarding tasks',
      icon: <Sparkles className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />,
      action: () => {
        if (onOpenGenesis) onOpenGenesis();
        else onOpenSettings();
        onClose();
      },
    },
    {
      id: 'knowledge',
      title: 'Knowledge',
      category: 'Workspace',
      subtitle: 'Search documents and ask questions',
      icon: <Layers className="w-4 h-4" />,
      action: () => {
        onNavigateWorkspace('knowledge');
        onClose();
      },
    },
    {
      id: 'calls',
      title: 'Calls',
      category: 'Workspace',
      subtitle: 'Review transcripts and commitments',
      icon: <Phone className="w-4 h-4" />,
      action: () => {
        onNavigateWorkspace('calls');
        onClose();
      },
    },
    {
      id: 'decisions',
      title: 'Decisions',
      category: 'Workspace',
      subtitle: 'Review decisions and their context',
      icon: <Scale className="w-4 h-4" />,
      action: () => {
        onNavigateWorkspace('decisions');
        onClose();
      },
    },
    {
      id: 'architecture',
      title: 'Architecture',
      category: 'Workspace',
      subtitle: 'Explore rules and code examples',
      icon: <Cpu className="w-4 h-4" />,
      action: () => {
        onNavigateWorkspace('architecture');
        onClose();
      },
    },
    {
      id: 'thinktank',
      title: 'Discussions',
      category: 'Workspace',
      subtitle: 'Open team channels',
      icon: <MessageSquare className="w-4 h-4" />,
      action: () => {
        onNavigateWorkspace('thinktank');
        onClose();
      },
    },
    {
      id: 'onboarding',
      title: 'Onboarding',
      category: 'Workspace',
      subtitle: 'Continue your checklist',
      icon: <Compass className="w-4 h-4" />,
      action: () => {
        onNavigateWorkspace('onboarding');
        onClose();
      },
    },
    {
      id: 'action-hub',
      title: 'Tasks',
      category: 'Task',
      subtitle: 'Track team commitments and extracted client action items',
      icon: <CheckSquare className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />,
      action: () => {
        onOpenActionHub();
        onClose();
      },
    },
    {
      id: 'memo',
      title: 'Record voice memo',
      category: 'Capture',
      subtitle: 'Record a memo and create a task',
      icon: <Mic className="w-4 h-4 text-[#B25000] dark:text-[#FF9F0A]" />,
      action: () => {
        onOpenMemo();
        onClose();
      },
    },
    {
      id: 'settings',
      title: 'Preferences',
      category: 'System',
      subtitle: 'Manage your workspace, dictionary and local services',
      icon: <Sliders className="w-4 h-4 text-[#6E6E73] dark:text-[#8E8E93]" />,
      action: () => {
        onOpenSettings();
        onClose();
      },
    },
  ];

  // Map federated search results into palette action items
  const federatedActionItems = useMemo<Record<string, PaletteActionItem[]>>(() => {
    const map: Record<string, PaletteActionItem[]> = {};

    federatedGroups.forEach((group) => {
      const categoryName = group.category;
      map[categoryName] = group.items.map((item) => {
        let icon = <FileText className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />;
        if (group.category === 'Calls') icon = <Phone size={16}/>;
        if (group.category === 'Decisions') {
          icon = <Scale className="w-4 h-4 text-[#30D158]" />;
        } else if (group.category === 'Action Items') {
          icon = <CheckSquare className="w-4 h-4 text-[#FF9500]" />;
        }

        return {
          id: item.id,
          title: item.title,
          category: categoryName,
          subtitle: item.subtitle,
          badge: item.badge,
          badgeColor: item.badgeColor,
          icon,
          action: () => {
            if (group.category === 'Action Items') {
              onSelectTask(item.id);
              onClose();
              return;
            }
            if (group.category === 'Calls') onSelectCall(item.id);
            if (item.targetWorkspace === 'decisions' && onSelectDecision && item.targetId) {
              onSelectDecision(item.targetId);
            } else if (item.targetWorkspace === 'knowledge' && onSelectDocument && item.targetId) {
              onSelectDocument(item.targetId);
            }
            if (item.targetWorkspace) {
              onNavigateWorkspace(item.targetWorkspace);
            }
            onClose();
          },
        };
      });
    });

    return map;
  }, [federatedGroups, onNavigateWorkspace, onClose, onSelectDecision, onSelectDocument, onSelectTask, onSelectCall]);

  // Filter local actions by query
  const filteredQuickActions = useMemo(() => {
    if (!query.trim()) return quickActions;
    const lower = query.trim().toLowerCase();
    return quickActions.filter(
      (item) =>
        item.title.toLowerCase().includes(lower) ||
        item.category.toLowerCase().includes(lower) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(lower))
    );
  }, [query, quickActions]);

  // Build flattened list of all visible items for index-based keyboard navigation
  const flatItems = useMemo<PaletteActionItem[]>(() => {
    const list: PaletteActionItem[] = [];

    // Add federated items first if query is present
    Object.values(federatedActionItems).forEach((items) => {
      list.push(...items);
    });

    // Add matching quick actions
    if(scope==='All'||scope==='Commands')list.push(...(scope==='All'&&!query.trim()?filteredQuickActions.slice(0,5):filteredQuickActions));
    else return list.filter(item=>item.category===scope);

    return list;
  }, [federatedActionItems, filteredQuickActions, scope, query]);

  const panel=useModal(isOpen,onClose);
  if(!isOpen)return null;
  const active=flatItems[activeIndex];
  const group=(item:PaletteActionItem)=>['Action Items','Documents','Calls','Decisions'].includes(item.category)?item.category:'Commands';
  const label=(name:string)=>name==='Action Items'?'Tasks':name;
  const changeScope=(name:string)=>{setScope(name);setActiveIndex(0);inputRef.current?.focus()};
  return createPortal(<div className="desk-veil palette-veil" onClick={onClose}>
    <div className="search-window" role="dialog" aria-modal="true" aria-label="Find a record" ref={panel} tabIndex={-1} onClick={e=>e.stopPropagation()}>
      <header><Search size={20} aria-hidden="true" />
        <input autoFocus aria-label="Search workspace" ref={inputRef} role="combobox" aria-autocomplete="list" aria-expanded="true"
          aria-controls="lookup-results" aria-activedescendant={!isLoading&&active?'match-'+activeIndex:undefined}
          placeholder={scope==='All'?'Search workspace':('Search '+label(scope).toLowerCase())} maxLength={200} value={query}
          onChange={e=>{setQuery(e.target.value);setActiveIndex(0)}}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing)return;
            if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();onClose();return}
            if(isLoading||!flatItems.length)return;
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){
              e.preventDefault();setActiveIndex(n=>(n+flatItems.length+(e.key==='ArrowUp'?-1:1))%flatItems.length);
            }else if(e.key==='Enter'){e.preventDefault();active?.action()}
          }}/>
        <select className="search-scope-select" aria-label="Search category" value={scope} onChange={e=>changeScope(e.target.value)}>
          {['All','Documents','Calls','Decisions','Action Items','Commands'].map(name=>
            <option key={name} value={name}>{name === 'All' ? 'All types' : label(name)}</option>)}
        </select>
        <button type="button" className="search-dismiss" aria-label="Close search" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </header>
      {failed&&<p role="alert">Could not reach the workspace. Commands are still available.</p>}
      <div className="lookup-list" id="lookup-results" role="listbox" aria-label="Search results" aria-busy={isLoading}>
        {!isLoading&&flatItems.map((item,i)=><React.Fragment key={item.category+':'+item.id}>
          {scope==='All'&&(!i||group(item)!==group(flatItems[i-1]))&&<div role="presentation" className="section-label">{label(group(item))}</div>}
          <div id={'match-'+i} role="option" aria-selected={i===activeIndex} data-current-command={i===activeIndex}
            onMouseMove={()=>setActiveIndex(i)} onMouseDown={e=>e.preventDefault()} onClick={item.action}>
            <span className="lookup-icon" aria-hidden="true">{item.icon}</span><div><strong>{item.title}</strong><small>{item.subtitle}</small></div>
            {item.badge&&<span className="lookup-badge">{item.badge}</span>}<ArrowRight size={15} aria-hidden="true"/>
          </div>
        </React.Fragment>)}
      </div>
      {!flatItems.length&&!isLoading&&<p>{query.trim()?'No matches. Try another word or category.':'Type to search '+label(scope).toLowerCase()+'.'}</p>}
      <div role="status" className={isLoading?'search-progress':'sr-only'}>{isLoading?'Searching…':flatItems.length+' '+(flatItems.length===1?'result':'results')}</div>
    </div></div>,document.body);
};
