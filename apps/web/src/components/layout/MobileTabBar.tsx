import { useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { Layers, Phone, MessageSquare, Scale, Cpu, Compass, MoreHorizontal } from 'lucide-react';
import type { WorkspaceId, UserRole } from '../../types/contracts';
import { ROLE_WORKSPACES } from '../../state/useSessionStore';

interface MobileTabBarProps {
  currentWorkspace: WorkspaceId;
  onSelectWorkspace: (workspace: WorkspaceId) => void;
  onOpenMore: () => void;
  moreActive?: boolean;
  currentRole: UserRole;
}

const workspaces = [
  { id: 'knowledge', label: 'Knowledge', icon: Layers },
  { id: 'calls', label: 'Calls', icon: Phone },
  { id: 'thinktank', label: 'Discuss', icon: MessageSquare },
  { id: 'decisions', label: 'Decisions', icon: Scale },
  { id: 'architecture', label: 'Architecture', icon: Cpu },
  { id: 'onboarding', label: 'Onboarding', icon: Compass },
] as const;

export function MobileTabBar({
  currentWorkspace, onSelectWorkspace, onOpenMore, moreActive = false, currentRole,
}: MobileTabBarProps) {
  const allowed = ROLE_WORKSPACES[currentRole] || ['knowledge', 'thinktank', 'onboarding'];
  const tabs = workspaces.filter(tab => allowed.includes(tab.id)).slice(0, 4);
  const workspaceIndex = tabs.findIndex(tab => tab.id === currentWorkspace);
  const selected = moreActive || workspaceIndex < 0 ? tabs.length : workspaceIndex;

  const [dragPosition, setDragPosition] = useState<number | null>(null);
  const gesture = useRef<{ pointer: number; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  function position(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const slotWidth = width / (tabs.length + 1);
    return Math.min(tabs.length, Math.max(0, (event.clientX - left) / slotWidth - 0.5));
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    if (!current.moved) {
      const horizontal = Math.abs(event.clientX - current.x);
      if (horizontal < 7 || horizontal < Math.abs(event.clientY - current.y)) return;
      current.moved = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setDragPosition(position(event));
  }

  function finish(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    gesture.current = null;
    setDragPosition(null);
    if (!commit) return;

    // Activate direct taps on pointerup as well. Some touch browsers
    // suppress the synthetic click immediately after a captured drag.
    if (!current.moved) {
      if (event.pointerType !== 'touch' ||
          Math.hypot(event.clientX - current.x, event.clientY - current.y) >= 7) return;
      suppressClick.current = true;
    }

    const next = tabs[Math.round(position(event))];
    if (next) {
      if (next.id !== currentWorkspace) onSelectWorkspace(next.id);
    } else {
      onOpenMore();
    }
  }

  const style = {
    '--dock-count': tabs.length + 1,
    '--dock-position': dragPosition ?? selected,
  } as CSSProperties;

  return (
    <nav className="mobile-dock md:hidden" aria-label="Mobile Navigation">
      <div className="dock-track" style={style} data-dragging={dragPosition !== null}
        onPointerDown={start} onPointerMove={move}
        onPointerUp={event => finish(event, true)}
        onPointerCancel={event => finish(event, false)}
        onLostPointerCapture={event => {
          // Touch initially captures to the pressed button. Its capture loss
          // bubbles here when the track takes over.
          if (event.target === event.currentTarget) finish(event, false);
        }}
        onPointerLeave={event => {
          if (!gesture.current?.moved) finish(event, false);
        }}
        onClickCapture={event => {
          if (!suppressClick.current || event.detail === 0) return;
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}>
        <div className="dock-lens" aria-hidden="true" />
        {tabs.map(({ id, label, icon: Icon }, index) => (
          <button key={id} type="button"
            aria-current={currentWorkspace === id ? 'page' : undefined}
            data-highlight={selected === index}
            onClick={() => onSelectWorkspace(id)}>
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        <button type="button" aria-expanded={moreActive}
          aria-current={workspaceIndex < 0 ? 'location' : undefined}
          data-highlight={selected === tabs.length} onClick={onOpenMore}>
          <MoreHorizontal aria-hidden="true" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}
