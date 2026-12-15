import { useEffect, useState } from 'react';
import { taskReviewsApi, TaskReview, TaskReviewEntry, TaskReviewSummary } from '../../services/taskReviewsApi';
import { Button } from '../primitives/Button';
import { Dialog } from '../primitives/Dialog';

const groups = {
  commitment: 'Unresolved call commitments',
  decision: 'Decisions needing follow-through',
  task: 'Outstanding tasks',
} as const;

export function formatTaskReview(entries: TaskReviewEntry[], date: Date) {
  return [
    `# TARS follow-through review · ${date.toLocaleString()}`,
    ...Object.entries(groups).flatMap(([group, title]) => {
      const rows = entries.filter(entry => entry.group === group);
      return ['', `## ${title} (${rows.length})`, ...(rows.length ? rows.map(row => '- ' + row.text) : ['- None'])];
    }),
  ].join('\n');
}

type ReviewDestination = { label: string; open: () => void };

export function TaskReviewHistory({ current, initial, onClose, resolveDestination }: {
  current?: TaskReviewEntry[];
  initial?: TaskReview;
  onClose: () => void;
  resolveDestination?: (entry: TaskReviewEntry) => ReviewDestination | undefined;
}) {
  const [summaries, setSummaries] = useState<TaskReviewSummary[]>([]);
  const [selected, setSelected] = useState(initial);
  const [busy, setBusy] = useState(!initial);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const load = async (before?: number) => {
    setBusy(true);
    setError('');
    try {
      const page = await taskReviewsApi.list(before);
      setSummaries(previous => before ? [...previous, ...page] : page);
      setHasMore(page.length === 20);
    } catch {
      setError('Could not load review history.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { if (!initial) void load(); }, []);

  const open = async (id: string) => {
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      setSelected(await taskReviewsApi.get(id));
    } catch {
      setError('Could not open that review. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const saved = selected?.entries ?? [];
  const savedByKey = new Map(saved.map(entry => [entry.key, entry]));
  const currentByKey = new Map(current?.map(entry => [entry.key, entry]));
  const changed = current?.filter(entry => savedByKey.has(entry.key) && savedByKey.get(entry.key)?.text !== entry.text) ?? [];
  const added = current?.filter(entry => !savedByKey.has(entry.key)) ?? [];
  const noLongerOpen = saved.filter(entry => !currentByKey.has(entry.key));
  const renderChange = (entry: TaskReviewEntry, label: string, previous?: string) => {
    const destination = resolveDestination?.(entry);
    return <li key={entry.key} className="flex flex-wrap items-start justify-between gap-2 border-t border-[var(--line)] pt-2">
      <div className="min-w-0 flex-1 break-words">
        <strong>{label}</strong> {entry.text}
        {previous && <div className="text-[var(--subtle)]">Previously {previous}</div>}
      </div>
      {destination ? <Button size="sm" onClick={destination.open}>{destination.label}</Button>
        : <span className="text-xs text-[var(--subtle)]">Record unavailable</span>}
    </li>;
  };

  return <Dialog isOpen onClose={onClose} title="Review history" width="max-w-2xl">
    <div className="max-h-[65dvh] overflow-y-auto space-y-3">
      {busy && <p role="status">Loading reviews…</p>}
      {error && <p role="alert">{error}</p>}
      {selected ? <>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => { setSelected(undefined); void load(); }}>All saved reviews</Button>
          <Button size="sm" onClick={async () => {
            try {
              await navigator.clipboard.writeText(formatTaskReview(saved, new Date(selected.created_at)));
              setCopied(true);
            } catch {
              setError('Clipboard unavailable. You can select and copy the saved brief below.');
            }
          }}>{copied ? 'Copied' : 'Copy saved brief'}</Button>
        </div>
        {current && <details className="rounded-lg border border-[var(--line)] p-3">
          <summary className="cursor-pointer">
            Changes since this review · {added.length} added · {changed.length} updated · {noLongerOpen.length} off the agenda
          </summary>
          <ul className="mt-2 space-y-2">
            {added.map(entry => renderChange(entry, 'Added'))}
            {changed.map(entry => renderChange(entry, 'Updated', savedByKey.get(entry.key)?.text))}
            {noLongerOpen.map(entry => renderChange(entry, 'Off the agenda'))}
          </ul>
        </details>}
        <pre aria-label="Saved review brief" className="whitespace-pre-wrap break-words select-text rounded-lg bg-[var(--sheet)] p-3">
          {formatTaskReview(saved, new Date(selected.created_at))}
        </pre>
      </> : <>
        {!busy && !error && !summaries.length && <p>No saved reviews yet.</p>}
        <ul className="space-y-2">
          {summaries.map(review => <li key={review.id}>
            <Button size="sm" disabled={busy} onClick={() => void open(review.id)}>
              Open review from {new Date(review.created_at).toLocaleString()}
            </Button>
          </li>)}
        </ul>
        {hasMore && <Button size="sm" disabled={busy} onClick={() => void load(summaries.at(-1)?.cursor)}>Load older reviews</Button>}
        {error && !summaries.length && <Button size="sm" onClick={() => void load()}>Retry history</Button>}
      </>}
    </div>
  </Dialog>;
}
