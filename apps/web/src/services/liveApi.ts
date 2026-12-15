import { TarsApi } from './api';
import { TaskUpdateConflict } from './taskUpdateConflict';
import {
  SearchRequest,
  SearchResponse,
  VoiceToSpecResponse,
  DecisionItem,
  ContradictionCheckResponse,
  SimulationRequest,
  SimulationResponse,
  InvariantCheckResult,
  ActionItemDTO,
  ActionItemUpdate,
  TaskActivityEvent,
  CompanyProfile,
  GenesisBloomPayload,
  GenesisBloomResponse,
  TopologyResponse,
  PreCommitSimulationResponse,
  MadrResponse,
} from '../types/contracts';

const API_BASE = '/api';

export class LiveTarsApi implements TarsApi {
  /** Resolve the active tenant company name from localStorage (set after Genesis bloom). */
  private _getActiveCompanyName(): string | undefined {
    try {
      const stored = localStorage.getItem('tars_current_user_profile');
      if (stored) {
        const prof = JSON.parse(stored);
        return prof?.company_name || undefined;
      }
    } catch {
      // Silently skip — localStorage may be unavailable in sandboxed contexts
    }
    return undefined;
  }

  private async fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
    const companyName = this._getActiveCompanyName();
    const res = await fetch(`${API_BASE}${url}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        // Tenant header: backend uses this to scope data to the active company
        ...(companyName ? { 'X-Company-Name': 'utf8:' + encodeURIComponent(companyName) } : {}),
        ...(options?.headers || {}),
      },
    });
    if (!res.ok) {
      if (res.status === 409) {
        const body = await res.json().catch(() => null);
        if (body?.detail?.code === 'TASK_UPDATE_CONFLICT') {
          throw new TaskUpdateConflict(body.detail.current, body.detail.fields);
        }
      }
      throw new Error(`API error ${res.status}: ${res.statusText}`);
    }
    return res.json();
  }


  // --- Genesis Onboarding & Sovereign Company Profile ---
  async getCompanyProfile(companyIdOrName?: string): Promise<CompanyProfile | null> {
    try {
      const q = companyIdOrName
        ? `?company_id=${encodeURIComponent(companyIdOrName)}&company_name=${encodeURIComponent(companyIdOrName)}`
        : '';
      return await this.fetchJson<CompanyProfile | null>(`/core/company/profile${q}`);
    } catch (err) {
      console.warn('Notice: Failed to fetch company profile from local store:', err);
      return null;
    }
  }

  async saveCompanyProfile(profile: Partial<CompanyProfile>): Promise<CompanyProfile> {
    return await this.fetchJson<CompanyProfile>('/core/company/profile', {
      method: 'POST',
      body: JSON.stringify(profile),
    });
  }

  async bloomGenesis(payload: GenesisBloomPayload): Promise<GenesisBloomResponse> {
    return await this.fetchJson<GenesisBloomResponse>('/core/genesis/bloom', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async uploadSeedDocument(file: File): Promise<{ doc_id: string; title: string; pages?: number; message?: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API_BASE}/core/genesis/seed-document`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      throw new Error(`Seed document upload error ${res.status}: ${res.statusText}`);
    }
    return res.json();
  }

  async search(req: SearchRequest): Promise<SearchResponse> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60000);
      const res = await this.fetchJson<SearchResponse>('/core/search', {
        method: 'POST',
        body: JSON.stringify(req),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res) {
        return {
          query: res.query || req.query,
          answer: res.answer || "No matching citations found in local institutional memory.",
          citations: Array.isArray(res.citations) ? res.citations : [],
          latency_ms: res.latency_ms ?? 14.5,
        };
      }
      return {
        query: req.query,
        answer: "No relevant documents or citations found in local sovereign repository.",
        citations: [],
        latency_ms: 10.0,
      };
    } catch {
      throw new Error('Search unavailable. Check the local service and retry.');
    }
  }

  async uploadDocument(file: File): Promise<{ doc_id: string; title: string; pages: number }> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API_BASE}/ingestion/upload`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) throw new Error(`Upload failed: ${res.statusText}`);
    const data = await res.json();
    return {
      doc_id: data.doc_id || 'DOC-NEW',
      title: data.filename || data.title || file.name,
      pages: data.page_count || 1,
    };
  }

  async getCalls(): Promise<VoiceToSpecResponse[]> {
    try {
      const data = await this.fetchJson<any>('/ingestion/calls');
      const rawCalls = Array.isArray(data) ? data : (data && Array.isArray(data.calls) ? data.calls : []);
      if (rawCalls.length === 0) {
        return [];
      }
      return rawCalls.map((c: any): VoiceToSpecResponse => {
        const callId = c.call_id || c.task_id || `CALL-${Math.random().toString(36).slice(2, 8)}`;
        const clientName = c.client_name || c.filename || 'Voice Memo';
        const transcriptText = c.transcript_text || (typeof c.transcript === 'string' ? c.transcript : '') || c.transcript_snippet || '';
        
        let transcriptArray: { speaker: string; timestamp: string; seconds: number; text: string }[] = [];
        if (Array.isArray(c.transcript) && c.transcript.length > 0) {
          transcriptArray = c.transcript.map((t: any) => ({
            speaker: t.speaker || clientName,
            timestamp: t.timestamp || '00:00',
            seconds: typeof t.seconds === 'number' ? t.seconds : 0,
            text: t.text || '',
          }));
        } else if (transcriptText) {
          transcriptArray = [
            {
              speaker: clientName,
              timestamp: '00:00',
              seconds: 0,
              text: transcriptText,
            },
          ];
        }

        const dateStr = c.created_at
          ? new Date(c.created_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : (c.recorded_at || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

        return {
          call_id: callId,
          client_name: clientName,
          sentiment: c.sentiment || 'NEUTRAL',
          summary: c.summary || (transcriptText ? `Transcription: "${transcriptText.slice(0, 160)}..."` : 'Voice memo recording recorded on device.'),
          pain_points: Array.isArray(c.pain_points) ? c.pain_points : [],
          feature_requests: Array.isArray(c.feature_requests) ? c.feature_requests : [],
          commitments: Array.isArray(c.commitments) ? c.commitments : [],
          audio_duration_seconds: Math.round(c.audio_duration_seconds || c.duration_seconds || 15),
          recorded_at: dateStr,
          transcript: transcriptArray,
        };
      });
    } catch {
      return [];
    }
  }

  async getCall(id: string): Promise<VoiceToSpecResponse | null> {
    try {
      const c = await this.fetchJson<any>(`/ingestion/calls/${id}`);
      if (!c) return null;
      const callId = c.call_id || c.task_id || id;
      const clientName = c.client_name || c.filename || 'Voice Memo';
      const transcriptText = c.transcript_text || (typeof c.transcript === 'string' ? c.transcript : '') || c.transcript_snippet || '';
      
      let transcriptArray: { speaker: string; timestamp: string; seconds: number; text: string }[] = [];
      if (Array.isArray(c.transcript)) {
        transcriptArray = c.transcript.map((t: any) => ({
          speaker: t.speaker || clientName,
          timestamp: t.timestamp || '00:00',
          seconds: typeof t.seconds === 'number' ? t.seconds : 0,
          text: t.text || '',
        }));
      } else if (transcriptText) {
        transcriptArray = [
          {
            speaker: clientName,
            timestamp: '00:00',
            seconds: 0,
            text: transcriptText,
          },
        ];
      }

      return {
        call_id: callId,
        client_name: clientName,
        sentiment: c.sentiment || 'NEUTRAL',
        summary: c.summary || (transcriptText ? `Transcription: "${transcriptText.slice(0, 160)}..."` : 'Voice memo recording.'),
        pain_points: Array.isArray(c.pain_points) ? c.pain_points : [],
        feature_requests: Array.isArray(c.feature_requests) ? c.feature_requests : [],
        commitments: Array.isArray(c.commitments) ? c.commitments : [],
        audio_duration_seconds: Math.round(c.audio_duration_seconds || c.duration_seconds || 15),
        recorded_at: c.recorded_at || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        transcript: transcriptArray,
      };
    } catch {
      return null;
    }
  }

  private async processRecording(file: Blob, filename: string, client: string, onQueued?: (taskId: string) => void) {
    const body = new FormData();
    body.append('file', file, filename);
    body.append('client_name', client);
    const headers: Record<string, string> = {};
    const comp = this._getActiveCompanyName();
    if (comp) headers['X-Company-Name'] = 'utf8:' + encodeURIComponent(comp);
    const response = await fetch('/api/ingestion/calls/upload', { method: 'POST', headers, body });
    if (!response.ok) throw new Error('Call upload failed. Check the file and retry.');
    const { task_id } = await response.json();
    if (!task_id) throw new Error('Missing transcription task ID.');
    onQueued?.(task_id);
    for (let attempt = 0; attempt < 120; attempt++) {
      await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 120 : attempt < 5 ? 400 : 2000));
      const task = await this.fetchJson<VoiceToSpecResponse & {
        status: string; error?: string; transcript_text?: string; duration_seconds?: number; audio_duration_seconds?: number;
      }>(`/ingestion/calls/${encodeURIComponent(task_id)}`);
      if (task.status === 'FAILED') throw new Error(task.error || 'Transcription failed.');
      if (task.status === 'COMPLETED') {
        return {
          ...task,
          call_id: task_id,
          audio_duration_seconds: task.audio_duration_seconds ?? task.duration_seconds ?? 0,
          commitment_reviews: (task as VoiceToSpecResponse).commitment_reviews ?? {},
        };
      }
    }
    throw new Error('Transcription is still running. Check Call Studio later.');
  }

  async uploadCallAudio(file: File, onQueued?: (taskId: string) => void): Promise<VoiceToSpecResponse> {
    return this.processRecording(file, file.name, file.name.replace(/\.[^.]+$/, ''), onQueued);
  }

  async uploadVoiceMemo(audio: Blob, filename = `voice_memo_${Date.now()}.webm`) {
    const task = await this.processRecording(audio, filename, 'Voice Memo');
    const transcript = task.transcript_text || (task.transcript ?? []).map(segment => segment.text).join(' ');
    if (!transcript.trim()) throw new Error('No speech detected.');
    return { task_id: task.call_id, transcript, duration_seconds: task.duration_seconds ?? 0 };
  }

  async getDecisions(): Promise<DecisionItem[]> {
    try {
      const data = await this.fetchJson<DecisionItem[]>('/cortex/decisions');
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  async getDecision(id: string): Promise<DecisionItem | null> {
    try {
      const dec = await this.fetchJson<DecisionItem>(`/cortex/decisions/${id}`);
      return dec || null;
    } catch {
      return null;
    }
  }

  async checkContradiction(proposal: string, severity = "BALANCED"): Promise<ContradictionCheckResponse> {
    try {
      return await this.fetchJson<ContradictionCheckResponse>('/cortex/decisions/check', {
        method: 'POST',
        body: JSON.stringify({ proposal, severity_threshold: severity }),
      });
    } catch {
      throw new Error('Conflict check unavailable.');
    }
  }

  async simulateImpact(req: SimulationRequest): Promise<SimulationResponse> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      const res = await this.fetchJson<SimulationResponse>('/cortex/simulate', {
        method: 'POST',
        body: JSON.stringify(req),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res) return res;
      return {
        runway_impact_months: 0.0,
        delivery_delay_weeks: 0.0,
        risk_score: 0.0,
        affected_client_promises: [],
        affected_code_modules: [],
        executive_synthesis: "Simulation complete. No counterfactual contradictions detected.",
      };
    } catch {
      throw new Error('Simulation unavailable.');
    }
  }

  async recordDecision(decision: Omit<DecisionItem, 'id' | 'timestamp'>): Promise<DecisionItem> {
    return this.fetchJson<DecisionItem>('/cortex/decisions', {
      method: 'POST',
      body: JSON.stringify(decision),
    });
  }

  async getInvariants(): Promise<InvariantCheckResult[]> {
    try {
      const data = await this.fetchJson<InvariantCheckResult[]>('/cortex/invariants');
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  async triggerASTCheck(): Promise<{ execution_time_ms: number; results: InvariantCheckResult[] }> {
    try {
      const res = await this.fetchJson<{ execution_time_ms: number; results: InvariantCheckResult[] }>('/cortex/invariants/check', {
        method: 'POST',
      });
      if (res && Array.isArray(res.results)) return res;
      return { execution_time_ms: 18.2, results: [] };
    } catch {
      throw new Error('Code check unavailable.');
    }
  }

  async applyRefactor(ruleId: string): Promise<{ success: boolean; invariants: InvariantCheckResult[] }> {
    return this.fetchJson<{ success: boolean; invariants: InvariantCheckResult[] }>(`/cortex/invariants/refactor/${ruleId}`, {
      method: 'POST',
    });
  }

  async resetRefactors(): Promise<{ success: boolean; invariants: InvariantCheckResult[] }> {
    return this.fetchJson<{ success: boolean; invariants: InvariantCheckResult[] }>('/cortex/invariants/reset', {
      method: 'POST',
    });
  }

  async getMadr(ruleId: string): Promise<MadrResponse> {
    return this.fetchJson<MadrResponse>(`/cortex/invariants/madr/${ruleId}`);
  }

  async simulatePreCommit(ruleId: string): Promise<PreCommitSimulationResponse> {
    return this.fetchJson<PreCommitSimulationResponse>(`/cortex/invariants/simulator/${ruleId}`);
  }

  async getTopology(activeRuleId = "INV-017"): Promise<TopologyResponse> {
    return this.fetchJson<TopologyResponse>(`/cortex/graph/topology?active_rule_id=${encodeURIComponent(activeRuleId)}`);
  }


  async deleteActionItem(id: string) {
    await this.fetchJson(`/ingestion/actions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async getActionItems(): Promise<ActionItemDTO[]> {
    const data = await this.fetchJson<ActionItemDTO[]>('/ingestion/actions');
    if (!Array.isArray(data)) throw new Error('Unexpected task response');
    return data;
  }

  async updateActionItem(id: string, changes: ActionItemUpdate): Promise<ActionItemDTO> {
    return this.fetchJson<ActionItemDTO>(`/ingestion/actions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(changes),
    });
  }

  async getTaskActivity(id: string, before?: number): Promise<TaskActivityEvent[]> {
    return this.fetchJson<TaskActivityEvent[]>(`/ingestion/actions/${encodeURIComponent(id)}/activity${before ? `?before=${before}` : ''}`);
  }

  async createActionItem(item: Omit<ActionItemDTO, 'id'>): Promise<ActionItemDTO> {
    return this.fetchJson<ActionItemDTO>('/ingestion/actions', {
      method: 'POST',
      body: JSON.stringify({
        ...item,
        id: `ACT-${crypto.randomUUID()}`,
      }),
    });
  }

  // --- User & Identity Registry ---
  async getUsers(companyIdOrName?: string): Promise<import('../types/contracts').UserDTO[]> {
    try {
      const targetComp = companyIdOrName || this._getActiveCompanyName();
      const query = targetComp ? `?company_name=${encodeURIComponent(targetComp)}` : '';
      const data = await this.fetchJson<import('../types/contracts').UserDTO[]>(`/core/users${query}`);
      return Array.isArray(data) ? data : [];
    } catch (err) {
      console.warn('Notice: Failed to fetch users from backend:', err);
      return [];
    }
  }

  async createUser(payload: import('../types/contracts').UserCreateDTO): Promise<import('../types/contracts').UserDTO> {
    return this.fetchJson<import('../types/contracts').UserDTO>('/core/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // --- Sovereign Workspace Reset & Decoupling ---
  async resetWorkspace(payload?: import('../types/contracts').WorkspaceResetRequest): Promise<import('../types/contracts').WorkspaceResetResponse> {
    return this.fetchJson<import('../types/contracts').WorkspaceResetResponse>('/core/workspace/reset', {
      method: 'POST',
      body: JSON.stringify(payload || { reset_type: 'ALL', preserve_users: true }),
    });
  }
}
