import React, { useState, useEffect, useRef } from 'react';
import { getDecisionPredecessors, indexDecisionReplacements } from '../../state/decisionReplacements';
import { realtimeBus } from '../../services/realtime';
import { TaskUpdateConflict } from '../../services/taskUpdateConflict';
import { Drawer } from '../primitives/Drawer';
import { ActionItemDTO, ActionItemUpdate, DecisionItem, UserProfile, VoiceToSpecResponse } from '../../types/contracts';
import { Dialog } from '../primitives/Dialog';
import { formatTaskReview, TaskReviewHistory } from './TaskReviewHistory';
import { taskReviewsApi, TaskReview, TaskReviewEntry } from '../../services/taskReviewsApi';
import { api } from '../../services/client';
import { ingestionApi } from '../../services/ingestionApi';
import { decisionsApi } from '../../services/decisionsApi';
import { ActionItemRow } from './ActionItemRow';
import { TaskActivity } from './TaskActivity';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { EmptyState } from '../primitives/EmptyState';
import { Button } from '../primitives/Button';
import {
  CheckCircle2,
  Copy,
  Check,
  Plus,
  Kanban,
  List,
  Calendar,
  User,
  ExternalLink,
} from 'lucide-react';

interface ActionHubDrawerProps {
  selectedTask?: string | null;
  taskDecision?: { id: string; title: string } | null;
  onCancelDecisionDraft?: () => void;
  isOpen: boolean;
  onClose: () => void;
  actionItems: ActionItemDTO[];
  tasksReady: boolean;
  currentUser?: UserProfile | null;
  onStatusChange: (id: string, newStatus: ActionItemDTO['status']) => void;
  onUpdateTask: (id: string, changes: ActionItemUpdate) => Promise<ActionItemDTO>;
  onNavigateSource: (sourceType: string, sourceId: string, offset?: string) => void;
  onReviewCommitment: (callId: string, index: number, text: string, inspectOnly?: boolean) => void;
  onSelectTask: (id: string) => void;
  onAddItem: (item: Omit<ActionItemDTO, 'id'>) => Promise<void>;
  onDeleteItem?: (id: string) => void;
}

type FilterStatus = 'ALL' | 'OPEN' | 'IN_PROGRESS' | 'DONE';
type LayoutView = 'list' | 'kanban' | 'review';

function dateFieldValue(deadline: ActionItemDTO['deadline']) {
  if (deadline == null) return '';
  const date = new Date(deadline);
  if (!Number.isFinite(date.getTime())) return '';
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
}

const hasOwner = (task: ActionItemDTO) => {
  const name = task.owner?.trim().toLowerCase();
  return Boolean(name && name !== 'unassigned');
};

export const ActionHubDrawer: React.FC<ActionHubDrawerProps> = ({
  isOpen, selectedTask, taskDecision, onCancelDecisionDraft,
  onClose,
  actionItems,
  tasksReady,
  currentUser,
  onStatusChange,
  onUpdateTask,
  onNavigateSource,
  onReviewCommitment,
  onSelectTask,
  onAddItem,
  onDeleteItem,
}) => {
  const [sort,setSort]=useState('recent');
  const [filter, setFilter] = useState<FilterStatus>('ALL');
  const [layout, setLayout] = useState<LayoutView>('list');
  const [copiedStandup, setCopiedStandup] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [teamMembers, setTeamMembers] = useState<string[]>([]);
  const [reviewCalls, setReviewCalls] = useState<VoiceToSpecResponse[]>([]);
  const [reviewDecisions, setReviewDecisions] = useState<DecisionItem[]>([]);
  const [reviewLoading, setReviewLoading] = useState(true);
  const [reviewFailed, setReviewFailed] = useState(false);
  const [reviewAttempt, setReviewAttempt] = useState(0);
  const [history, setHistory] = useState<{ initial?: TaskReview } | null>(null);
  const [savingReview, setSavingReview] = useState(false);
  const [briefError, setBriefError] = useState('');
  const pendingReview = useRef<{ id: string; content: string } | undefined>(undefined);

  const saveReview = async (entries: TaskReviewEntry[]) => {
    if (savingReview) return;
    const content = JSON.stringify(entries);
    if (pendingReview.current?.content !== content) pendingReview.current = { id: crypto.randomUUID(), content };
    setSavingReview(true);
    setBriefError('');
    try {
      const initial = await taskReviewsApi.save(pendingReview.current.id, entries);
      pendingReview.current = undefined;
      setHistory({ initial });
    } catch {
      setBriefError('Could not save the review. Try again.');
    } finally {
      setSavingReview(false);
    }
  };
  const [handoff, setHandoff] = useState<{
    task: ActionItemDTO; owner: string; due: string; status: ActionItemDTO['status']; reason: string;
  } | null>(null);
  const [activity, setActivity] = useState<ActionItemDTO | null>(null);
  const [handoffSaving, setHandoffSaving] = useState(false);
  const [handoffError, setHandoffError] = useState('');
  const [handoffConflict, setHandoffConflict] = useState<TaskUpdateConflict | null>(null);
  const editHandoff = (task: ActionItemDTO) => {
    setHandoffError('');
    setHandoffConflict(null);
    setHandoff({ task, owner: hasOwner(task) ? task.owner : '', due: dateFieldValue(task.deadline), status: task.status, reason: '' });
  };

  const resolveHandoffConflict = (keepEdits: boolean) => {
    if (!handoff || !handoffConflict) return;
    const { current, fields } = handoffConflict;
    const ownerChanged = handoff.owner.trim() !== (hasOwner(handoff.task) ? handoff.task.owner : '');
    const keep = (field: typeof fields[number], edited: boolean) => edited && (keepEdits || !fields.includes(field));
    const task = { ...handoff.task, ...current };
    setHandoff({
      ...handoff,
      task,
      owner: keep('owner', ownerChanged) ? handoff.owner : hasOwner(task) ? task.owner : '',
      due: keep('deadline', handoff.due !== dateFieldValue(handoff.task.deadline)) ? handoff.due : dateFieldValue(task.deadline),
      status: keep('status', handoff.status !== handoff.task.status) ? handoff.status : task.status,
    });
    setHandoffConflict(null);
  };

  const saveHandoff = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!handoff || handoffSaving || handoffConflict) return;
    const changes: ActionItemUpdate = {};
    const previousOwner = hasOwner(handoff.task) ? handoff.task.owner : '';
    if (handoff.owner.trim() !== previousOwner) changes.owner = handoff.owner.trim() || 'Unassigned';
    if (handoff.due !== dateFieldValue(handoff.task.deadline)) {
      changes.deadline = handoff.due ? new Date(`${handoff.due}T00:00`).getTime() : null;
    }
    if (handoff.status !== handoff.task.status) changes.status = handoff.status;
    setHandoffSaving(true);
    setHandoffError('');
    try {
      if (Object.keys(changes).length) {
        const { owner, status, deadline } = handoff.task;
        await onUpdateTask(handoff.task.id, {
          ...changes,
          reason: handoff.reason.trim() || undefined,
          expected: { owner, status, deadline: deadline ?? null },
        });
      }
      setHandoff(null);
    } catch (error) {
      if (error instanceof TaskUpdateConflict) setHandoffConflict(error);
      else setHandoffError('Could not save the handoff. Your edits are still here.');
    } finally {
      setHandoffSaving(false);
    }
  };

  useEffect(() => {
    if (!isOpen || layout !== 'review') return;
    let pending: AbortController | undefined;
    setReviewLoading(true);
    setReviewFailed(false);
    const load = () => {
      pending?.abort();
      const request = new AbortController();
      pending = request;
      Promise.all([
        ingestionApi.getCalls(request.signal, true),
        decisionsApi.getDecisions(request.signal, true),
      ]).then(([calls, decisions]) => {
        if (request.signal.aborted) return;
        setReviewCalls(calls);
        setReviewDecisions(decisions);
        setReviewFailed(false);
      }).catch(() => {
        if (!request.signal.aborted) setReviewFailed(true);
      }).finally(() => {
        if (!request.signal.aborted) setReviewLoading(false);
      });
    };
    load();
    const unsubscribe = realtimeBus.subscribe(event => {
      if (['CALL_COMMITMENT_REVIEWED', 'CALL_DELETED', 'TRANSCRIPTION_COMPLETED',
        'DECISION_MUTATION', 'CONNECTED'].includes(event.event)) load();
    });
    return () => { pending?.abort(); unsubscribe(); };
  }, [isOpen, layout, currentUser?.company_name, reviewAttempt]);

  // New task form state
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [owner, setOwner] = useState(currentUser?.name || 'Unassigned');
  const [department, setDepartment] = useState('General');
  const [priority, setPriority] = useState<ActionItemDTO['priority']>('MEDIUM');
  const [due, setDue] = useState('');

  useEffect(() => {
    if (!isOpen || !taskDecision) return;
    setTitle('');
    setDesc('');
    setOwner('Unassigned');
    setDue('');
    setSaveError('');
  }, [isOpen, taskDecision]);

  useEffect(() => {
    if (!taskDecision) setOwner(currentUser?.name || 'Unassigned');
  }, [currentUser?.name, taskDecision]);

  useEffect(() => {
    if (isOpen) {
      api.getUsers()
        .then((users) => {
          if (users && users.length > 0) {
            const names = Array.from(new Set(users.map((u) => u.name).filter(Boolean)));
            setTeamMembers(names);
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  const [taskQuery, setTaskQuery] = useState('');
  useEffect(() => {
    if (!isOpen) return;
    setTaskQuery(selectedTask || '');
    if (selectedTask) { setFilter('ALL'); setLayout('list'); }
  }, [selectedTask, isOpen]);
  const weight:Record<string,number>={URGENT:4,HIGH:3,MEDIUM:2,LOW:1};
  const matches = actionItems.filter(item => selectedTask && taskQuery === selectedTask
    ? item.id === selectedTask
    : [item.title,item.id,item.description,item.department,item.owner,item.priority].join(' ').toLowerCase().includes(taskQuery.trim().toLowerCase()));
  if(sort==='priority')matches.sort((a,b)=>(weight[b.priority||'']||0)-(weight[a.priority||'']||0));
  if(sort==='deadline')matches.sort((a,b)=>(a.deadline||Infinity)-(b.deadline||Infinity));
  const filteredItems = matches.filter((item) => {
    if (filter === 'ALL') return true;
    return item.status === filter;
  });

  const openCount = matches.filter((i) => i.status === 'OPEN').length;
  const inProgressCount = matches.filter((i) => i.status === 'IN_PROGRESS').length;
  const doneCount = matches.filter((i) => i.status === 'DONE').length;

  const handleCopyStandup = async () => {
    const standupText = `TARS daily summary (${new Date().toLocaleDateString()}):\n\n` +
      `IN PROGRESS (${inProgressCount}):\n` +
      matches
        .filter((i) => i.status === 'IN_PROGRESS')
        .map((i) => `• [${i.owner}] ${i.title ? `${i.title}: ` : ''}${i.description} (Source: ${i.source_id})`)
        .join('\n') +
      `\n\nOPEN (${openCount}):\n` +
      matches
        .filter((i) => i.status === 'OPEN')
        .map((i) => `• [${i.owner}] ${i.title ? `${i.title}: ` : ''}${i.description} (Source: ${i.source_id})`)
        .join('\n') +
      `\n\nCOMPLETED (${doneCount}):\n` +
      matches
        .filter((i) => i.status === 'DONE')
        .map((i) => `• [${i.owner}] ${i.title ? `${i.title}: ` : ''}${i.description}`)
        .join('\n');

    try { await navigator.clipboard.writeText(standupText); }
    catch { window.prompt('Copy the summary', standupText); return; }
    setCopiedStandup(true);
    setTimeout(() => setCopiedStandup(false), 2000);
  };

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const handleCreateTask = async () => {
    if (!desc.trim() || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await onAddItem({
        title: title.trim() || undefined,
        description: desc.trim(),
        owner,
        department,
        priority,
        status: 'OPEN',
        source_type: taskDecision ? 'DECISION' : 'CHAT',
        source_id: taskDecision?.id ?? 'Manual Standup Task',
        source_offset: '',
        deadline: due ? new Date(`${due}T00:00`).getTime() : null,
      });
      setFilter('ALL');setTaskQuery('');setLayout('list');
      setTitle('');
      setDesc('');
      setDue('');
      setAddModalOpen(false);
    } catch {
      setSaveError('Could not save this task. Check the gateway and retry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <Drawer
      isOpen={isOpen}
      onClose={() => { setAddModalOpen(false); setHandoff(null); setHistory(null); setActivity(null); onClose(); }}
      title="Tasks"
      subtitle={matches.length ? (doneCount+" of "+matches.length+" completed") : "No tasks in this view"}
      width={layout==='kanban'?"max-w-5xl":"max-w-md sm:max-w-2xl"}
      footer={
        <div className="flex items-center justify-between text-[12px] text-[#6E6E73] dark:text-[#8E8E93] w-full">
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums">{openCount} open · {inProgressCount} started</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={copiedStandup ? <Check className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" /> : <Copy className="w-3.5 h-3.5" />}
            onClick={handleCopyStandup}
          >
            {copiedStandup ? 'Copied!' : 'Copy Standup'}
          </Button>
        </div>
      }
    >
      <div className="task-meter" aria-hidden="true">{(['DONE','IN_PROGRESS','OPEN'] as const).map(status=>
        <i key={status} data-phase={status} style={{flex:matches.filter(item=>item.status===status).length}}/>)}</div>
      <div className="task-tools">
        <SegmentedControl
          size="sm"
          options={[
            { value: 'ALL', label: 'All', badge: matches.length },
            { value: 'OPEN', label: 'Open', badge: openCount },
            { value: 'IN_PROGRESS', label: 'In Progress', badge: inProgressCount },
            { value: 'DONE', label: 'Done', badge: doneCount },
          ]}
          value={filter}
          onChange={(v) => setFilter(v as FilterStatus)}
        />

        <div className="flex items-center gap-2">
          <SegmentedControl
            size="sm"
            options={[
              { value: 'list', label: 'List' },
              { value: 'kanban', label: 'Kanban' },
              { value: 'review', label: 'Review' },
            ]}
            value={layout}
            onChange={(v) => setLayout(v as LayoutView)}
          />
          <Button
            variant="primary"
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => setAddModalOpen(true)}
          >
            Add Task
          </Button>
        </div>
      </div>

      {layout !== 'review' && <div className="task-search">
      <input type="search" value={taskQuery} onChange={e => setTaskQuery(e.target.value)}
        placeholder="Find a task by title, owner or priority" aria-label="Find tasks"
        className="w-full my-2 bg-transparent border border-tars-separator rounded-xl px-3 py-2 text-sm"/>
      <select aria-label="Sort tasks" value={sort} onChange={e=>setSort(e.target.value)}>
        <option value="recent">Default order</option><option value="priority">Priority</option><option value="deadline">Due date</option>
      </select></div>}
      {/* Add Task Quick Form */}
      {(addModalOpen || taskDecision) && (
        <div className="p-4 rounded-[16px] border border-black/[0.08] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] space-y-3">
          <div className="section-label">
            {taskDecision ? 'New decision follow-up' : 'New task'}
          </div>
          {taskDecision && <p className="text-sm text-[var(--subtle)]">{taskDecision.title}</p>}
          <input
            type="text"
            autoFocus aria-label="Task title" placeholder="Short Title (optional)..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3.5 py-2 text-[13px] rounded-[10px] border border-black/[0.10] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-black dark:text-white placeholder-[#8E8E93] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] transition-all"
          />
          <textarea
            rows={2}
            aria-label="Task description" placeholder="Describe the action..."
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            className="w-full px-3.5 py-2 text-[13px] rounded-[10px] border border-black/[0.10] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-black dark:text-white placeholder-[#8E8E93] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] transition-all"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <select
                aria-label="Task owner" value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="px-2.5 py-1.5 text-[12px] rounded-[10px] border border-black/[0.10] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none"
              >
                {owner && !teamMembers.includes(owner) && (
                  <option value={owner}>{owner}</option>
                )}
                {teamMembers.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
                {!teamMembers.includes('Unassigned') && owner !== 'Unassigned' && (
                  <option value="Unassigned">Unassigned</option>
                )}
              </select>

              <select
                aria-label="Task department" value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="px-2.5 py-1.5 text-[12px] rounded-[10px] border border-black/[0.10] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none"
              >
                <option value="General">General</option>
                <option value="Executive">Executive</option>
                <option value="Engineering">Engineering</option>
                <option value="Product">Product</option>
                <option value="Sales">Sales</option>
              </select>

              <select
                aria-label="Task priority" value={priority}
                onChange={(e) => setPriority(e.target.value as any)}
                className="px-2.5 py-1.5 text-[12px] rounded-[10px] border border-black/[0.10] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-black dark:text-white focus:outline-none"
              >
                <option value="URGENT">Urgent</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>

            <label className="flex flex-wrap items-center gap-2 text-sm">
              Due date (optional)
              <input type="date" value={due} onChange={event => setDue(event.target.value)} className="rounded-lg border border-[var(--line)] bg-[var(--paper)] p-2" />
            </label>

            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => { setAddModalOpen(false); onCancelDecisionDraft?.(); }}>
                Cancel
              </Button>
              {saveError && <p role="alert" className="text-red-600 text-xs">{saveError}</p>}
              <Button disabled={!desc.trim()} loading={saving} variant="primary" size="sm" onClick={handleCreateTask}>
                Save Task
              </Button>
            </div>
          </div>
        </div>
      )}

      {layout !== 'review' && taskQuery && !matches.length && <button className="underline text-sm" onClick={()=>setTaskQuery('')}>Clear search</button>}
      {/* VIEW 1: LIST VIEW */}
      {layout === 'list' && (
        <div className="space-y-2">
          {filteredItems.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-5 h-5 text-[#0071E3] dark:text-[#0A84FF]" />}
              title="No tasks in this view"
              description={taskQuery?"Try a different title or owner.":"Use Add Task to record a new commitment."}
            />
          ) : (
            filteredItems.map((item) => (
              <ActionItemRow
                key={item.id}
                item={item}
                onStatusChange={onStatusChange}
                onNavigateSource={onNavigateSource}
                onDelete={onDeleteItem}
                onEditHandoff={editHandoff}
                onOpenActivity={setActivity}
              />
            ))
          )}
        </div>
      )}

      {layout==='kanban' && <div className="board" data-filtered={filter!=='ALL'}>
        {(['OPEN','IN_PROGRESS','DONE'] as const).filter(status=>filter==='ALL'||filter===status).map(status=>{
          const cards=matches.filter(item=>item.status===status);
          return <section key={status} data-status={status}>
            <h3>{{OPEN:'Open',IN_PROGRESS:'In progress',DONE:'Done'}[status]} <span>{cards.length}</span></h3>
            {!cards.length&&<p>No tasks</p>}
            {cards.map(item=><article key={item.id}>
              <div>{item.priority||'Medium'} <span>{item.deadline?new Date(item.deadline).toLocaleDateString(undefined,{month:'short',day:'numeric'}):''}</span></div>
              {item.title&&<strong>{item.title}</strong>}
              <p>{item.description}</p>
              <button type="button" className="text-xs hover:underline"
                aria-label={`Edit handoff for ${item.title || item.description}`}
                onClick={() => editHandoff(item)}>{item.owner?.trim() || 'Unassigned'}</button>
              <button type="button" className="text-xs hover:underline" onClick={() => setActivity(item)}
                aria-label={`Activity for ${item.title || item.description}`}>Activity</button>
              <select value={status} aria-label={'Status of '+(item.title||item.description)} onChange={e=>onStatusChange(item.id,e.target.value as ActionItemDTO['status'])}>
                <option value="OPEN">Open</option><option value="IN_PROGRESS">In progress</option><option value="DONE">Done</option>
              </select>
            </article>)}
          </section>
        })}
      </div>}

      {layout === 'review' && (() => {
        if (reviewFailed) return <div role="alert" className="space-y-2">
          <p>Could not load the commitments and decisions for review.</p>
          <Button variant="secondary" size="sm" onClick={() => setReviewAttempt(attempt => attempt + 1)}>Retry review</Button>
          <Button size="sm" onClick={() => setHistory({})}>Review history</Button>
          {isOpen && history && <TaskReviewHistory initial={history.initial} onClose={() => setHistory(null)} />}
        </div>;
        if (reviewLoading) return <p role="status">Loading review…</p>;
        const unresolvedCommitments = reviewCalls.filter(call => call.commitment_reviews !== undefined).flatMap((call) =>
          (call.commitments || [])
            .map((text, idx) => ({ call, text, idx, reviewed: idx in (call.commitment_reviews ?? {}) || actionItems.some(task =>
              ['CALL', 'CLIENT_CALL'].includes(task.source_type)
              && task.source_id.replace(/^WSP-/, 'CALL-') === call.call_id.replace(/^WSP-/, 'CALL-')
              && task.description === text) }))
            .filter((entry) => !entry.reviewed)
        );
        const replacementIndex = indexDecisionReplacements(reviewDecisions);
        const decisionTasks = actionItems.filter(task => task.source_type === 'DECISION');
        const decisionsNeedingFollowThrough = reviewDecisions
          .filter((d) => (d.lifecycle_status || 'ACTIVE').toUpperCase() === 'ACTIVE')
          .map((dec) => {
            const linked = decisionTasks.filter(task => task.source_id === dec.id);
            const openLinked = linked.filter((t) => t.status !== 'DONE');
            const predecessors = getDecisionPredecessors(dec.id, replacementIndex);
            const earlierOpen = decisionTasks.filter(task => task.status !== 'DONE' && predecessors.has(task.source_id)).length;
            const summary = linked.length ? `${openLinked.length} of ${linked.length} open` : 'No follow-up tasks';
            return {
              dec,
              needsFollowThrough: linked.length === 0 || openLinked.length > 0 || earlierOpen > 0,
              summary: earlierOpen ? `${earlierOpen} open from earlier decisions · ${summary}` : summary,
            };
          })
          .filter(row => row.needsFollowThrough);
        const outstandingTasks = actionItems.filter((t) => t.status !== 'DONE');
        const startOfToday = new Date().setHours(0, 0, 0, 0);
        const overdueTasks = outstandingTasks.filter(t => t.deadline != null && t.deadline < startOfToday);
        const unassignedTasks = outstandingTasks.filter(t => !hasOwner(t));
        const unscheduledTasks = outstandingTasks.filter(t => t.deadline == null);

        const entries: TaskReviewEntry[] = [
          ...unresolvedCommitments.map(({ call, text, idx }) => ({
            key: `commitment:${call.call_id}:${idx}`, group: 'commitment' as const,
            text: `[${call.client_name} / ${call.call_id}] ${text}`,
          })),
          ...decisionsNeedingFollowThrough.map(({ dec, summary }) => ({
            key: `decision:${dec.id}`, group: 'decision' as const,
            text: `[${dec.id}] ${dec.title} (${summary})`,
          })),
          ...outstandingTasks.map(t => ({
            key: `task:${t.id}`, group: 'task' as const,
            text: `[${t.status}] ${t.title || t.description} · ${hasOwner(t) ? t.owner : 'Unassigned'} · ${dateFieldValue(t.deadline) || 'No due date'} [Source: ${t.source_id}]`,
          })),
        ];
        const handleCopyBrief = async () => {
          setBriefError('');
          try {
            await navigator.clipboard.writeText(formatTaskReview(entries, new Date()));
            setCopiedBrief(true);
            setTimeout(() => setCopiedBrief(false), 2000);
          } catch { setBriefError('Clipboard unavailable. Save the review to open a selectable brief.'); }
        };
        const resolveDestination = (entry: TaskReviewEntry) => {
          const id = entry.key.slice(entry.group.length + 1);
          const open = (label: string, navigate: () => void) => ({
            label,
            open: () => { setHistory(null); navigate(); },
          });
          if (entry.group === 'task') {
            if (actionItems.some(task => task.id === id)) return open('Open task', () => {
              setFilter('ALL');
              setLayout('list');
              setTaskQuery(id);
              onSelectTask(id);
            });
          } else if (entry.group === 'decision') {
            if (reviewDecisions.some(decision => decision.id === id)) {
              return open('Open decision', () => onNavigateSource('DECISION', id));
            }
          } else {
            // Earlier snapshots have the call ID and index in the key, and the original text in the brief.
            const separator = id.lastIndexOf(':');
            if (separator < 1) return;
            const callId = id.slice(0, separator);
            const index = Number(id.slice(separator + 1));
            const call = reviewCalls.find(record => record.call_id === callId);
            if (!call) return;
            const marker = ` / ${callId}] `;
            const boundary = entry.text.indexOf(marker);
            const text = boundary < 0 ? '' : entry.text.slice(boundary + marker.length);
            if (Number.isInteger(index) && text && call.commitments[index] === text) {
              return open('Open commitment', () => onReviewCommitment(callId, index, text, true));
            }
            return open('Open call', () => onNavigateSource('CALL', callId));
          }
        };

        return (
          <div className="space-y-5" aria-label="Follow-through review">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
              <div className="text-xs font-mono text-[var(--subtle)]">
                {overdueTasks.length} overdue · {unassignedTasks.length} unassigned · {unscheduledTasks.length} without a due date
              </div>
              <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setHistory({})}>Review history</Button>
              <Button size="sm" variant="primary" disabled={!tasksReady || savingReview}
                onClick={() => void saveReview(entries)}>
                {savingReview ? 'Saving…' : 'Save review'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={copiedBrief ? <Check className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" /> : <Copy className="w-3.5 h-3.5" />}
                onClick={handleCopyBrief}
                disabled={!tasksReady}
              >
                {copiedBrief ? 'Copied Brief' : 'Copy Executive Brief'}
              </Button>
              </div>
            </div>
            {briefError && <p role="alert">{briefError}</p>}
            {isOpen && history && <TaskReviewHistory initial={history.initial} current={tasksReady ? entries : undefined}
              resolveDestination={resolveDestination} onClose={() => setHistory(null)} />}

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-mono uppercase tracking-wider text-[var(--subtle)]">
                  Unresolved call commitments ({unresolvedCommitments.length})
                </h3>
              </div>
              {unresolvedCommitments.length === 0 ? (
                <p className="text-xs text-[var(--subtle)]">All call commitments have been reviewed.</p>
              ) : (
                <div className="space-y-2">
                  {unresolvedCommitments.map(({ call, text, idx }) => (
                    <div key={`${call.call_id}-${idx}`} className="p-3 rounded-[12px] border border-[var(--line)] bg-[var(--paper)] flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[11px] font-mono text-[var(--subtle)]">{call.client_name}</div>
                        <p className="text-sm text-[var(--ink)]">{text}</p>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<ExternalLink className="w-3.5 h-3.5" />}
                        onClick={() => onReviewCommitment(call.call_id, idx, text)}
                      >
                        Review
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-mono uppercase tracking-wider text-[var(--subtle)]">
                Decisions with unfinished follow-through ({decisionsNeedingFollowThrough.length})
              </h3>
              {decisionsNeedingFollowThrough.length === 0 ? (
                <p className="text-xs text-[var(--subtle)]">All active decisions have completed follow-up work.</p>
              ) : (
                <div className="space-y-2">
                  {decisionsNeedingFollowThrough.map(({ dec, summary }) => (
                    <div key={dec.id} className="p-3 rounded-[12px] border border-[var(--line)] bg-[var(--paper)] flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[11px] font-mono text-[var(--subtle)]">
                          {dec.id} · {summary}
                        </div>
                        <p className="text-sm font-medium text-[var(--ink)]">{dec.title}</p>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<ExternalLink className="w-3.5 h-3.5" />}
                        onClick={() => onNavigateSource('DECISION', dec.id)}
                      >
                        Open
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-mono uppercase tracking-wider text-[var(--subtle)]">
                Outstanding tasks ({outstandingTasks.length})
              </h3>
              {outstandingTasks.length === 0 ? (
                <p className="text-xs text-[var(--subtle)]">No open or in-progress tasks.</p>
              ) : (
                <div className="space-y-2">
                  {outstandingTasks.map((item) => (
                    <ActionItemRow
                      key={item.id}
                      item={item}
                      onStatusChange={onStatusChange}
                      onNavigateSource={onNavigateSource}
                      onDelete={onDeleteItem}
                      onEditHandoff={editHandoff}
                      onOpenActivity={setActivity}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        );
      })()}
    </Drawer>
    {isOpen && activity && <TaskActivity key={activity.id} task={activity} onClose={() => setActivity(null)} />}
    {isOpen && handoff && (
      <Dialog isOpen onClose={() => { if (!handoffSaving) setHandoff(null); }}
        title="Edit task handoff" description={handoff.task.title || handoff.task.description}>
        <form onSubmit={saveHandoff} className="space-y-4">
          <label className="grid gap-1.5">
            Task owner
            <input value={handoff.owner} list="task-handoff-owners" placeholder="Unassigned"
              disabled={handoffSaving} onChange={event => setHandoff({ ...handoff, owner: event.target.value })}
              className="rounded-lg border border-[var(--line)] bg-[var(--paper)] p-2" />
          </label>
          <datalist id="task-handoff-owners">
            {teamMembers.map(name => <option key={name} value={name} />)}
          </datalist>
          <label className="grid gap-1.5">
            Due date
            <input type="date" value={handoff.due} disabled={handoffSaving}
              onChange={event => setHandoff({ ...handoff, due: event.target.value })}
              className="rounded-lg border border-[var(--line)] bg-[var(--paper)] p-2" />
          </label>
          <label className="grid gap-1.5">
            Task status
            <select value={handoff.status} disabled={handoffSaving}
              onChange={event => setHandoff({ ...handoff, status: event.target.value as ActionItemDTO['status'] })}
              className="rounded-lg border border-[var(--line)] bg-[var(--paper)] p-2">
              <option value="OPEN">Open</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="DONE">Done</option>
            </select>
          </label>
          <label className="grid gap-1.5">
            Reason for change (optional)
            <textarea rows={2} maxLength={500} value={handoff.reason} disabled={handoffSaving}
              onChange={event => setHandoff({ ...handoff, reason: event.target.value })}
              className="rounded-lg border border-[var(--line)] bg-[var(--paper)] p-2" />
          </label>
          {handoffError && <p role="alert">{handoffError}</p>}
          {handoffConflict && <div role="alert" className="space-y-2 rounded-lg border border-[var(--line)] p-3">
            <p>Someone changed this task while you were editing it. Compare their saved values with yours.</p>
            <ul className="space-y-1">
              {handoffConflict.fields.includes('owner') && <li>Current owner · {handoffConflict.current.owner || 'Unassigned'}</li>}
              {handoffConflict.fields.includes('deadline') && <li>Current due date · {dateFieldValue(handoffConflict.current.deadline) || 'No due date'}</li>}
              {handoffConflict.fields.includes('status') && <li>Current status · {{
                OPEN: 'Open', IN_PROGRESS: 'In progress', DONE: 'Done',
              }[handoffConflict.current.status]}</li>}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => resolveHandoffConflict(false)}>Use saved values</Button>
              <Button type="button" size="sm" onClick={() => resolveHandoffConflict(true)}>Keep my edits</Button>
            </div>
          </div>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={handoffSaving} onClick={() => setHandoff(null)}>Cancel</Button>
            <Button type="submit" disabled={handoffSaving || Boolean(handoffConflict)}>{handoffSaving ? 'Saving…' : 'Save handoff'}</Button>
          </div>
        </form>
      </Dialog>
    )}
    </>
  );
};
