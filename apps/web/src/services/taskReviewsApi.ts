export interface TaskReviewEntry {
  key: string;
  group: 'commitment' | 'decision' | 'task';
  text: string;
}

export interface TaskReviewSummary {
  id: string;
  cursor: number;
  created_at: number;
}

export type TaskReview = Omit<TaskReviewSummary, 'cursor'> & { entries: TaskReviewEntry[] };

async function request<T>(suffix = '', init?: RequestInit): Promise<T> {
  const response = await fetch('/api/ingestion/task-reviews' + suffix, init);
  if (!response.ok) throw new Error('Task review request failed');
  return response.json();
}

export const taskReviewsApi = {
  save(id: string, entries: TaskReviewEntry[]) {
    return request<TaskReview>('', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, entries }),
    });
  },
  list(before?: number) {
    return request<TaskReviewSummary[]>(before ? `?before=${before}` : '');
  },
  get(id: string) {
    return request<TaskReview>(`/${encodeURIComponent(id)}`);
  },
};
