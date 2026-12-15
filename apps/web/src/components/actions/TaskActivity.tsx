import { useEffect, useState } from 'react';
import { api } from '../../services/client';
import { ActionItemDTO, TaskActivityEvent, TaskActivityField } from '../../types/contracts';
import { Button } from '../primitives/Button';
import { Dialog } from '../primitives/Dialog';

const labels = { owner: 'Owner', deadline: 'Due date', status: 'Status' };
const statuses: Record<string, string> = { OPEN: 'Open', IN_PROGRESS: 'In progress', DONE: 'Done' };

function displayValue(field: TaskActivityField, value: string | number | null) {
  if (field === 'deadline') return value == null ? 'No due date' : new Date(value).toLocaleDateString();
  if (field === 'status') return statuses[String(value)] ?? String(value);
  return value || 'Unassigned';
}

export function TaskActivity({ task, onClose }: { task: ActionItemDTO; onClose: () => void }) {
  const [events, setEvents] = useState<TaskActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const load = async (before?: number) => {
    setLoading(true);
    setFailed(false);
    try {
      const page = await api.getTaskActivity(task.id, before);
      setEvents(previous => before ? [...previous, ...page] : page);
      setHasMore(page.length === 20);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [task.id]);

  return <Dialog isOpen title="Task activity" description={task.title || task.description} onClose={onClose}>
    <div className="max-h-[60dvh] overflow-y-auto space-y-3">
      {loading && <p role="status">Loading activity…</p>}
      {failed && <p role="alert">Could not load task activity.</p>}
      {!loading && !failed && !events.length && <p>No recorded changes yet.</p>}
      <ol className="divide-y divide-[var(--line)]">
        {events.map(event => <li key={event.id} className="space-y-1.5 py-2.5">
          <div className="text-xs text-[var(--subtle)]">
            <time dateTime={new Date(event.created_at).toISOString()}>{new Date(event.created_at).toLocaleString()}</time>
            {event.actor && <> · {event.actor}</>}
          </div>
          {event.changes.map(({ field, before, after }) => <div key={field}>
            <strong>{labels[field]}</strong> · {displayValue(field, before)} → {displayValue(field, after)}
          </div>)}
          {event.reason && <p className="whitespace-pre-wrap break-words">{event.reason}</p>}
        </li>)}
      </ol>
      {!loading && failed && !events.length && <Button size="sm" onClick={() => void load()}>Retry activity</Button>}
      {!loading && hasMore && <Button size="sm" onClick={() => void load(events.at(-1)?.id)}>Load older activity</Button>}
    </div>
  </Dialog>;
}
