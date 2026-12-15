import React from 'react';
import { ActionItemDTO } from '../../types/contracts';
import { CheckCircle2, Circle, Clock, User, Calendar, Pencil, Trash2 } from 'lucide-react';
import { ProvenanceLink } from '../provenance/ProvenanceLink';

interface ActionItemRowProps {
  item: ActionItemDTO;
  onStatusChange: (id: string, newStatus: ActionItemDTO['status']) => void;
  onNavigateSource: (sourceType: string, sourceId: string, offset?: string) => void;
  onDelete?: (id: string) => void;
  onEditHandoff: (item: ActionItemDTO) => void;
  onOpenActivity: (item: ActionItemDTO) => void;
}

export const ActionItemRow: React.FC<ActionItemRowProps> = ({
  item,
  onStatusChange,
  onNavigateSource,
  onDelete,
  onEditHandoff,
  onOpenActivity,
}) => {
  const nextStatus = (curr: ActionItemDTO['status']): ActionItemDTO['status'] => {
    if (curr === 'OPEN') return 'IN_PROGRESS';
    if (curr === 'IN_PROGRESS') return 'DONE';
    return 'OPEN';
  };

  const isDone = item.status === 'DONE';

  const statusConfig = {
    OPEN: {
      icon: <Circle className="w-4 h-4 text-[#6E6E73] dark:text-[#8E8E93]" />,
      badge: 'text-[#6E6E73] dark:text-[#8E8E93] bg-black/[0.04] dark:bg-white/[0.06] border-black/[0.09] dark:border-white/[0.10]',
      label: 'Open',
    },
    IN_PROGRESS: {
      icon: <Clock className="w-4 h-4 text-black dark:text-white" />,
      badge: 'text-black dark:text-white bg-black/[0.08] dark:bg-white/[0.12] border-black/[0.15] dark:border-white/[0.20]',
      label: 'In Progress',
    },
    DONE: {
      icon: <CheckCircle2 className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />,
      badge: 'text-[var(--ink)] bg-[var(--rail)] border-[var(--line)]',
      label: 'Done',
    },
  };

  const priorityStyles: Record<string, string> = {
    URGENT: 'text-[#902015] dark:text-[#ffb5ac] bg-[#FF3B30]/10 border-[#FF3B30]/25 font-bold',
    HIGH: 'text-[#754900] dark:text-[#f5cb76] bg-[#E5A000]/10 border-[#E5A000]/25 font-medium',
    MEDIUM: 'text-black dark:text-white bg-black/[0.05] dark:bg-white/[0.08] border-black/[0.10] dark:border-white/[0.14] font-medium',
    LOW: 'text-[#6E6E73] dark:text-[#8E8E93] bg-black/[0.04] dark:bg-white/[0.06] border-black/[0.08] dark:border-white/[0.08]',
  };

  const config = statusConfig[item.status];
  const formattedDate = item.deadline
    ? new Date(item.deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : null;

  return (
    <div
      className={[
        'group flex items-start gap-3 p-3.5 rounded-[14px] select-text',
        'border border-black/[0.08] dark:border-white/[0.08]',
        'bg-white dark:bg-[#1C1C1E]',
        'hover:bg-black/[0.015] dark:hover:bg-white/[0.025]',
        'hover:border-black/[0.14] dark:hover:border-white/[0.16]',
        'hover:shadow-xs transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
        'task-row',
      ].join(' ')}
    >
      {/* Status toggle button */}
      <button
        type="button"
        onClick={() => onStatusChange(item.id, nextStatus(item.status))}
        className="mt-0.5 p-1 rounded-[8px] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] active:scale-[0.88] transition-all duration-150 focus-visible:outline-none shrink-0"
        title={`Advance status (${item.status})`}
      >
        {config.icon}
      </button>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          {item.title && (
            <span className="text-[13px] font-semibold text-black dark:text-white">
              {item.title}
            </span>
          )}
          {item.priority && (
            <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.2 rounded border ${priorityStyles[item.priority] || priorityStyles.MEDIUM}`}>
              {item.priority}
            </span>
          )}
          {item.department && (
            <span className="text-[10px] text-[#6E6E73] dark:text-[#8E8E93] bg-black/[0.03] dark:bg-white/[0.05] px-1.5 py-0.2 rounded border border-black/[0.06] dark:border-white/[0.08]">
              {item.department}
            </span>
          )}
        </div>

        <p
          className={[
            'text-[13px] font-medium leading-snug mt-1',
            isDone
              ? 'line-through text-[#8E8E93]'
              : 'text-[#3C3C43] dark:text-[#EBEBF5]',
          ].join(' ')}
        >
          {item.description}
        </p>

        {/* Metadata row */}
        <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-[#6E6E73] dark:text-[#8E8E93]">
          <button type="button" className="inline-flex items-center gap-1 hover:underline"
            aria-label={`Edit handoff for ${item.title || item.description}`}
            title="Edit owner and due date"
            onClick={() => onEditHandoff(item)}>
            <User className="w-3 h-3 opacity-70" />
            <span className="font-medium">{item.owner?.trim() || 'Unassigned'}</span>
            <Pencil aria-hidden="true" className="w-3 h-3 opacity-70" />
          </button>

          {formattedDate && (
            <>
              <span className="opacity-30">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Calendar className="w-3 h-3 opacity-70" />
                {formattedDate}
              </span>
            </>
          )}

          {item.source_id!=='Manual Standup Task'&&<>
          <span className="opacity-30">·</span>
          <ProvenanceLink
            type={
              ['CALL', 'CLIENT_CALL'].includes(item.source_type) ? 'call'
              : item.source_type === 'DECISION' ? 'decision'
              : item.source_type === 'ARCHITECTURE' ? 'code'
              : 'general'
            }
            sourceTitle={item.source_id}
            location={item.source_offset}
            onClick={() => onNavigateSource(item.source_type, item.source_id, item.source_offset)}
          /></>}
          <button type="button" className="hover:underline" onClick={() => onOpenActivity(item)}
            aria-label={`Activity for ${item.title || item.description}`}>Activity</button>
        </div>
      </div>

      {/* Trailing actions: status pill & delete */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onStatusChange(item.id, nextStatus(item.status))}
          className={[
            'text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-[6px] border shrink-0 transition-opacity hover:opacity-80',
            config.badge,
          ].join(' ')}
        >
          {config.label}
        </button>

        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(item.id)}
            className="p-1 text-[#8E8E93] hover:text-[#FF3B30] dark:hover:text-[#FF453A] rounded-[6px] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors opacity-0 group-hover:opacity-100"
            title="Delete action item"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
