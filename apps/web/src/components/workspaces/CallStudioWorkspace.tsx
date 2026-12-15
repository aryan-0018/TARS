import type { ActionItemDTO, DecisionItem } from '../../types/contracts';
import type { CallSource } from '../../state/useNavigationStore';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PageHeader } from '../layout/PageHeader';
import { Button } from '../primitives/Button';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { VoiceToSpecResponse } from '../../types/contracts';
import { ingestionApi } from '../../services/ingestionApi';
import { decisionsApi } from '../../services/decisionsApi';
import { realtimeBus } from '../../services/realtime';
import { EmptyState } from '../primitives/EmptyState';
import { Dialog } from '../primitives/Dialog';
import {
  Phone,
  Play,
  Pause,
  CheckCircle2,
  FileCheck,
  Search,
  Plus,
  UploadCloud,
  Trash2,
  AlertTriangle,
  CheckSquare,
  Square,
  X,
  Scale,
} from 'lucide-react';
import type { DecisionDraft } from '../../state/useNavigationStore';

interface CallStudioWorkspaceProps {
  activeCallId: string | null;
  callSource: CallSource | null;
  onCallSourceOpened: () => void;
  onSelectCall: (id: string) => void;
  actionItems: ActionItemDTO[];
  tasksReady: boolean;
  onOpenTask: (id: string) => void;
  onRefreshActions: () => Promise<void>;
  onPromoteDecision?: (draft: DecisionDraft) => void;
  onOpenDecision?: (id: string) => void;
}

const callKey = (id: string) => id.replace(/^WSP-/, 'CALL-');
const taskStatus = { OPEN: 'Open', IN_PROGRESS: 'In progress', DONE: 'Done' };

export const CallStudioWorkspace: React.FC<CallStudioWorkspaceProps> = ({
  activeCallId,
  callSource,
  onCallSourceOpened,
  onSelectCall,
  actionItems, tasksReady, onOpenTask, onRefreshActions,
  onPromoteDecision, onOpenDecision,
}) => {
  const [calls, setCalls] = useState<VoiceToSpecResponse[]>([]);
  const [selectedCall, setSelectedCall] = useState<VoiceToSpecResponse | null>(null);
  const callId = selectedCall?.call_id;
  const showDecisions = Boolean(onOpenDecision);
  const [decisionLoad, setDecisionLoad] = useState<{ callId: string; decisions?: DecisionItem[] }>();
  const [decisionRetry, setDecisionRetry] = useState(0);
  useEffect(() => {
    if (!callId || !showDecisions) return;
    let request: AbortController | undefined;
    const load = () => {
      request?.abort();
      const current = new AbortController();
      request = current;
      decisionsApi.getCallDecisions(callId, current.signal).then(decisions => {
        if (!current.signal.aborted) setDecisionLoad({ callId, decisions });
      }).catch(() => {
        if (!current.signal.aborted) setDecisionLoad({ callId });
      });
    };
    load();
    const unsubscribe = realtimeBus.subscribe(event => {
      if (event.event === 'DECISION_MUTATION') load();
    });
    return () => { request?.abort(); unsubscribe(); };
  }, [callId, showDecisions, decisionRetry]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSeconds, setPlaybackSeconds] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [selectedSpeaker, setSelectedSpeaker] = useState<string>('ALL');
  const [mobileTab, setMobileTab] = useState<'transcript' | 'summary' | 'specs' | 'commitments'>('transcript');
  const [activeInspectorTab, setActiveInspectorTab] = useState<'summary' | 'specs' | 'commitments'>('summary');
  const [linkedCommitment, setLinkedCommitment] = useState<{ callId: string; index: number } | null>(null);
  const commitmentRow = useRef<HTMLDivElement>(null);
  const [review, setReview] = useState<{ callId: string; index: number; original: string; description: string; owner: string; due: string } | null>(null);
  const [savingReview, setSavingReview] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [uploadError, setUploadError] = useState("");
  const [uploadingAudio, setUploadingAudio] = useState(false);

  // Deletion lifecycle & task pruning modal state (Bug 19)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [selectedDeleteTaskIds, setSelectedDeleteTaskIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteToast, setDeleteToast] = useState<string | null>(null);

  const audioInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const currentCall = useRef(activeCallId);
  currentCall.current = activeCallId;

  // AbortController guarded call loading (Bug 3)
  useEffect(() => {
    const controller = new AbortController();
    let latest = 0;
    const loadCalls = () => {
      const revision = ++latest;
      ingestionApi.getCalls(controller.signal).then((data) => {
        if (controller.signal.aborted || revision !== latest) return;
        setCalls(data);
        if (data.length > 0) {
          setSelectedCall(previous => {
            const wanted = currentCall.current || previous?.call_id;
            return data.find(call => wanted && callKey(call.call_id) === callKey(wanted)) ?? data[0];
          });
        } else {
          setSelectedCall(null);
          setIsPlaying(false);
          setPlaybackSeconds(0);
        }
      });
    };

    loadCalls();

    const unsub = realtimeBus.subscribe((evt) => {
      if (
        evt.event === 'TRANSCRIPTION_COMPLETED' ||
        evt.event === 'CALL_DELETED' ||
        evt.event === 'CALL_COMMITMENT_REVIEWED' ||
        evt.event === 'CONNECTED' ||
        evt.event === 'DROP_EVENT'
      ) {
        loadCalls();
      }
    });

    return () => {
      controller.abort();
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!activeCallId || calls.length === 0) return;
    const found = calls.find(c => callKey(c.call_id) === callKey(activeCallId));
    if (found) setSelectedCall(found);
  }, [activeCallId, calls]);

  const linkedTasks = actionItems.filter(item => selectedCall && item.source_id &&
    ['CALL', 'CLIENT_CALL'].includes(item.source_type) &&
    callKey(item.source_id) === callKey(selectedCall.call_id));
  const reviewedTaskIds = new Set(Object.values(selectedCall?.commitment_reviews ?? {}));
  useEffect(() => setSelectedDeleteTaskIds([]), [selectedCall?.call_id, deleteModalOpen]);

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setUploadError("");
    setUploadingAudio(true);
    try {
      const res = await ingestionApi.uploadCallAudio(e.target.files[0], (taskId) => {
        currentCall.current = taskId;
        onSelectCall(taskId);
      });
      currentCall.current = res.call_id;
      setCalls((prev) => [res, ...prev.filter(c => callKey(c.call_id) !== callKey(res.call_id))]);
      setSelectedCall(res);
      onSelectCall(res.call_id);
      void onRefreshActions();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploadingAudio(false);
      if (audioInputRef.current) audioInputRef.current.value = '';
    }
  };

  const handleSelectCallItem = (call: VoiceToSpecResponse) => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    currentCall.current = call.call_id;
    setSelectedCall(call);
    onSelectCall(call.call_id);
    setIsPlaying(false);
    setPlaybackSeconds(0);
  };

  const togglePlayback = () => {
    if (!selectedCall) return;
    if (isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsPlaying(false);
    } else {
      if (audioRef.current) {
        audioRef.current.playbackRate = playbackSpeed;
        const playPromise = audioRef.current.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => setIsPlaying(true))
            .catch((err) => {
              setUploadError('Playback unavailable. Check the recording format.');
              setIsPlaying(false);
            });
        } else {
          setIsPlaying(true);
        }
      }
    }
  };

  const handleSpeedChange = (spd: number) => {
    setPlaybackSpeed(spd);
    if (audioRef.current) {
      audioRef.current.playbackRate = spd;
    }
  };

  const formatSeconds = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const secs = Math.floor(sec % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const saveReview = async (decision: 'approve' | 'dismiss') => {
    if (!review || savingReview) return;
    setSavingReview(true);
    setReviewError('');
    try {
      const response = await fetch(`/api/ingestion/calls/${encodeURIComponent(review.callId)}/commitments/${review.index}/review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision, original: review.original, description: review.description, owner: review.owner,
          deadline: review.due ? new Date(`${review.due}T00:00`).getTime() : null,
        }),
      });
      if (!response.ok) throw new Error('Review failed');
      const { task_id } = await response.json();
      const applyReview = (call: VoiceToSpecResponse) => call.call_id === review.callId
        ? { ...call, commitment_reviews: { ...call.commitment_reviews, [review.index]: task_id } }
        : call;
      setCalls(previous => previous.map(applyReview));
      setSelectedCall(previous => previous ? applyReview(previous) : previous);
      setReview(null);
      void onRefreshActions();
    } catch {
      setReviewError('Could not save this review. Check the call and try again.');
    } finally {
      setSavingReview(false);
    }
  };

  // Interactive task pruning & call deletion
  const handleDeleteConfirm = async () => {
    if (!selectedCall) return;
    setIsDeleting(true);
    try {
      const res = await ingestionApi.deleteCall(selectedCall.call_id, selectedDeleteTaskIds);
      void onRefreshActions();
      setDeleteToast(
        `Call recording purged. Detached ${res.graph_nodes_detached} graph node(s), removed ${res.deleted_task_ids.length} Action Hub task(s), retained ${res.retained_task_ids.length} task(s).`
      );
      setTimeout(() => setDeleteToast(null), 6000);
      setDeleteModalOpen(false);

      const freshCalls = await ingestionApi.getCalls();
      setCalls(freshCalls);
      const nextCall = freshCalls[0] || null;
      setSelectedCall(nextCall);
      setIsPlaying(false);
      setPlaybackSeconds(0);
      if (nextCall) onSelectCall(nextCall.call_id);
    } catch (err) {
      window.alert('Could not confirm deletion. Refresh the call list before retrying.');
    } finally {
      setIsDeleting(false);
    }
  };

  const [turn, setTurn] = useState<number | null>(null);
  const [transcriptJump, setTranscriptJump] = useState<{ callId: string; index: number } | null>(null);
  const stream = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!transcriptJump || transcriptJump.callId !== selectedCall?.call_id) return;
    const row = stream.current?.children[transcriptJump.index] as HTMLElement | undefined;
    row?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    row?.focus({ preventScroll: true });
  }, [transcriptJump, selectedCall?.call_id]);
  const selectedCallKey = callKey(selectedCall?.call_id || '');
  useEffect(() => {
    setTranscriptSearch('');
    setSelectedSpeaker('ALL');
    setMobileTab('transcript');
    setActiveInspectorTab('summary');
    setTurn(null);
    setPlaybackSeconds(0);
    stream.current?.scrollTo(0,0);
  }, [selectedCallKey]);

  const transcript = selectedCall?.transcript || [];
  const normalize = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') || '';
  const commitmentSource = (commitment: string) => {
    const phrase = normalize(commitment);
    if (phrase.split(' ').length < 3) return -1;
    const needle = ` ${phrase} `;
    const matches = transcript.flatMap((line, index) => ` ${normalize(line.text)} `.includes(needle) ? [index] : []);
    return matches.length === 1 ? matches[0] : -1;
  };
  const selectedCallId = selectedCall?.call_id;
  const openTranscriptSource = useCallback((index: number) => {
    if (!selectedCallId) return;
    audioRef.current?.pause();
    setTranscriptSearch('');
    setSelectedSpeaker('ALL');
    setMobileTab('transcript');
    setTurn(index);
    setTranscriptJump({ callId: selectedCallId, index });
  }, [selectedCallId]);
  const openCommitmentReview = useCallback((callId: string, index: number, original: string) => {
    setReviewError('');
    setReview({ callId, index, original, description: original, owner: '', due: '' });
  }, []);
  useEffect(() => {
    if (!callSource || !selectedCall || callKey(callSource.id) !== callKey(selectedCall.call_id)) return;
    if ('commitment' in callSource) {
      const { index, text, inspectOnly } = callSource.commitment;
      setMobileTab('commitments');
      setActiveInspectorTab('commitments');
      if (inspectOnly) {
        setLinkedCommitment(selectedCall.commitments[index] === text ? { callId: selectedCall.call_id, index } : null);
      } else if (selectedCall.commitment_reviews && !(index in selectedCall.commitment_reviews)
          && selectedCall.commitments[index] === text && !linkedTasks.some(item => item.description === text)) {
        openCommitmentReview(selectedCall.call_id, index, text);
      }
    } else {
      const matchingLines = (selectedCall.transcript || []).flatMap((line, index) =>
        line.timestamp === callSource.offset && (!callSource.excerpt || line.text === callSource.excerpt) ? [index] : []);
      if (matchingLines.length === 1) openTranscriptSource(matchingLines[0]);
    }
    onCallSourceOpened();
  }, [callSource, selectedCall, linkedTasks, openCommitmentReview, openTranscriptSource, onCallSourceOpened]);
  useEffect(() => {
    if (!linkedCommitment) return;
    commitmentRow.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
    commitmentRow.current?.focus({ preventScroll: true });
  }, [linkedCommitment]);
  const speakers = Array.from(new Set(transcript.map(t => t.speaker)));
  const query = transcriptSearch.trim().toLowerCase();
  const filteredTranscript = transcript.filter(t =>
    (!query || t.text.toLowerCase().includes(query) || t.speaker.toLowerCase().includes(query)) &&
    (selectedSpeaker === 'ALL' || t.speaker === selectedSpeaker)
  );
  const selectedLine = isPlaying
    ? transcript.reduce<(typeof transcript)[number] | undefined>((line, next) =>
        next.seconds <= playbackSeconds && (!line || next.seconds >= line.seconds) ? next : line, undefined)
    : turn === null ? undefined : transcript[turn];
  const position = selectedLine ? filteredTranscript.indexOf(selectedLine) : -1;
  const jump = (index:number) => {
    const row = stream.current?.children[index] as HTMLElement | undefined;
    if (!row || !filteredTranscript[index]) return;
    audioRef.current?.pause();
    setTurn(transcript.indexOf(filteredTranscript[index]));
    row.scrollIntoView({block:'nearest',behavior:'instant'});
  };
  const highlight = (text:string) => {
    if (!query) return text;
    const lower=text.toLowerCase();
    const parts:React.ReactNode[]=[];
    let start=0;
    for(let at=lower.indexOf(query); at!==-1; at=lower.indexOf(query,start)){
      parts.push(text.slice(start,at),<mark key={at}>{text.slice(at,at+query.length)}</mark>);
      start=at+query.length;
    }
    return <>{parts}{text.slice(start)}</>;
  };
  const samples=Math.min(filteredTranscript.length,72);
  const scale=filteredTranscript.reduce((max,t)=>Math.max(max,t.text.length),1);

  return (
    <div className="call-studio space-y-4">
      {/* File Upload Hidden Input */}
      <input
        ref={audioInputRef}
        type="file"
        className="hidden"
        accept=".wav,.mp3,.m4a,.ogg,.flac,.txt,.srt,.vtt,.webm"
        onChange={handleAudioUpload}
      />

      {/* Persistent Audio Mount at root JSX level (Bug 3: never unmounted during call switching) */}
      <audio
        ref={audioRef}
        src={selectedCall?.has_audio ? `/api/ingestion/calls/${selectedCall.call_id}/audio` : undefined}
        preload="metadata"
        onTimeUpdate={(e) => {
          setPlaybackSeconds(Math.floor(e.currentTarget.currentTime));
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setPlaybackSeconds(0);
        }}
        className="hidden"
      />

      {/* Page Header */}
      <PageHeader

        title="Calls"
        description="Review transcripts, requests and commitments from customer calls."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              icon={<UploadCloud className="w-4 h-4" />}
              loading={uploadingAudio}
              onClick={() => audioInputRef.current?.click()}
            >
              Upload audio or transcript
            </Button>
          </div>
        }
      />

      {uploadError && <p role="alert" className="text-red-600 p-3">{uploadError}</p>}
      {/* Toast Notification for Deletion / Lifecycle events */}
      {deleteToast && (
        <div className="p-3.5 rounded-[12px] border border-[#0071E3]/[0.22] dark:border-[#0A84FF]/[0.22] bg-[#0071E3]/[0.08] dark:bg-[#0A84FF]/[0.10] text-[#0051A2] dark:text-[#0A84FF] text-[13px] flex items-center justify-between gap-2 animate-slide-up">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0071E3] dark:text-[#0A84FF]" />
            <span>{deleteToast}</span>
          </div>
          <button
            onClick={() => setDeleteToast(null)}
            className="text-[11px] font-medium opacity-60 hover:opacity-100 transition-opacity"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Single Tree Conditional: Render Empty State cleanly without unmounting audio element */}
      {!selectedCall ? (
        <EmptyState
          icon={<Phone className="w-5 h-5 text-[#8E8E93]" />}
          title="No client calls recorded yet"
          description="Upload a transcript or use a local Whisper model to transcribe a recording."
          actionLabel="Upload Audio Recording"
          onAction={() => audioInputRef.current?.click()}
        />
      ) : (
        <>
          {/* Call Selector Ribbon */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {calls.map((call) => (
              <button
                key={call.call_id}
                aria-pressed={selectedCall.call_id === call.call_id} onClick={() => handleSelectCallItem(call)}
                className={`px-3.5 py-2 rounded-[14px] text-xs font-medium border shrink-0 transition-all ${
                  selectedCall.call_id === call.call_id
                    ? 'border-black/[0.25] dark:border-white/[0.30] bg-white dark:bg-[#1C1C1E] font-semibold text-black dark:text-white shadow-sm ring-1 ring-black/[0.08] dark:ring-white/[0.12]'
                    : 'border-black/[0.08] dark:border-white/[0.08] bg-white/70 dark:bg-[#1C1C1E]/60 text-[#3C3C43] dark:text-[#EBEBF5] hover:bg-white dark:hover:bg-[#1C1C1E]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-black dark:text-white" />
                  <span>{call.client_name}</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-semibold ${
                      call.sentiment === 'URGENT'
                        ? 'bg-[#FF3B30]/[0.12] text-[#9e291d] dark:text-[#ff968b]'
                        : 'bg-black/[0.05] dark:bg-white/[0.08] text-[#3C3C43] dark:text-[#EBEBF5]'
                    }`}
                  >
                    {call.sentiment}
                  </span>
                </div>
              </button>
            ))}
          </div>

          {/* Apple Podcasts/Voice Memos-Style Audio Player */}
          <div className="call-meta space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold tracking-tight text-black dark:text-white">
                  {selectedCall.client_name}
                </h3>
                <p className="text-xs text-[#86868B] dark:text-[#8E8E93] mt-0.5">
                  {selectedCall.recorded_at}{selectedCall.audio_duration_seconds > 0 && ` · ${formatSeconds(selectedCall.audio_duration_seconds)}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {selectedCall.has_audio ? <>
                <div className="flex items-center rounded-full border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.05] p-0.5 text-xs">
                  {[1, 1.25, 1.5, 2].map((spd) => (
                    <button
                      key={spd}
                      aria-pressed={playbackSpeed === spd} onClick={() => handleSpeedChange(spd)}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-all ${
                        playbackSpeed === spd
                          ? 'bg-white dark:bg-[#323236] text-black dark:text-white shadow-xs font-semibold'
                          : 'text-[#86868B] dark:text-[#8E8E93] hover:text-black dark:hover:text-white'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  icon={isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  onClick={togglePlayback}
                >
                  {isPlaying ? 'Pause' : 'Play'}
                </Button>

                </> : <span className="text-xs">Transcript only</span>}
                {onPromoteDecision && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Scale className="w-3.5 h-3.5" />}
                    onClick={() => onPromoteDecision({
                      title: `${selectedCall.client_name} decision`,
                      category: 'PRODUCT',
                      context: selectedCall.summary || '',
                      source_type: 'CALL',
                      source_id: selectedCall.call_id,
                      source_excerpt: selectedCall.summary || '',
                    })}
                    className="text-xs"
                  >
                    Record decision
                  </Button>
                )}
                {/* Delete Call Button with Trash Icon (Bug 19) */}
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 className="w-3.5 h-3.5 text-[#FF3B30]" />}
                  onClick={() => setDeleteModalOpen(true)}
                  className="text-xs text-[#FF3B30] hover:bg-[#FF3B30]/10 border border-[#FF3B30]/20"
                >
                  Delete call
                </Button>

                {selectedCall.has_audio && <span className="text-xs tabular-nums">
                  {formatSeconds(playbackSeconds)} / {formatSeconds(selectedCall.audio_duration_seconds)}
                </span>}
              </div>
            </div>
            {selectedCall.has_audio && <input type="range" aria-label="Playback position"
              min={0} max={Math.max(1, selectedCall.audio_duration_seconds, playbackSeconds)}
              value={playbackSeconds} aria-valuetext={formatSeconds(playbackSeconds)}
              className="w-full cursor-pointer accent-blue-600"
              onChange={e => {
                if (!audioRef.current) return;
                audioRef.current.currentTime = e.currentTarget.valueAsNumber;
                setPlaybackSeconds(audioRef.current.currentTime);
              }}/>}
          </div>

          {/* Mobile Tab Switcher */}
          <div className="lg:hidden">
            <SegmentedControl
              options={[
                { value: 'transcript', label: 'Transcript' },
                { value: 'summary', label: 'Summary' },
                { value: 'specs', label: 'Requests' },
                { value: 'commitments', label: 'Commitments', badge: selectedCall.commitments.length },
              ]}
              value={mobileTab}
              onChange={v=>{
                setMobileTab(v);
                if(v!=='transcript') setActiveInspectorTab(v);
              }}
            />
          </div>

          {/* Main Analytical Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Timestamped Transcript with Search & Speaker Filter (7 cols) */}
            <div
              className={`lg:col-span-7 space-y-4 ${
                mobileTab !== 'transcript' ? 'hidden lg:block' : ''
              }`}
            >
              <div className="call-panel rounded-[20px] border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] p-5 space-y-4 shadow-sm">
                <div className="transcript-tools">
                  <h4 className="text-xs font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider">
                    Transcript
                  </h4>

                  {/* Transcript Search & Filter */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex items-center">
                      <Search className="w-3.5 h-3.5 text-[#8E8E93] absolute left-2.5 pointer-events-none" />
                      <input
                        type="search"
                        value={transcriptSearch}
                        onChange={e=>{setTranscriptSearch(e.target.value);setTurn(null);stream.current?.scrollTo(0,0)}}
                        aria-label="Search transcript" onKeyDown={e=>{if(e.key==="Enter" && filteredTranscript.length) jump((position+1)%filteredTranscript.length)}}
                        placeholder="Find in call"
                        className="pl-7 pr-2 py-1 text-xs rounded-[8px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white w-28 sm:w-36 focus:outline-none"
                      />
                    </div>

                    <select
                      value={selectedSpeaker}
                      aria-label="Filter speaker" onChange={e=>{setSelectedSpeaker(e.target.value);setTurn(null);stream.current?.scrollTo(0,0)}}
                      className="px-2 py-1 text-xs rounded-[8px] border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white appearance-none"
                    >
                      <option value="ALL">All Speakers</option>
                      {speakers.map((sp) => (
                        <option key={sp} value={sp}>
                          {sp}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {samples>0 && <div className="turn-map">
                  <div className="turn-scale" aria-hidden="true">
                    {Array.from({length:samples},(_,i)=>{
                      const index=Math.floor(i*filteredTranscript.length/samples);
                      const line=filteredTranscript[index];
                      return <i key={i} data-current={Math.floor(position*samples/filteredTranscript.length)===i}
                        style={{height:(5+33*(line.text.length/scale)**2)+'px'}}/>;
                    })}
                  </div>
                  <input type="range" min={0} max={filteredTranscript.length-1} value={Math.max(0,position)}
                    aria-label="Jump to transcript line" aria-valuetext={filteredTranscript[Math.max(0,position)].timestamp}
                    onClick={e=>jump(Number(e.currentTarget.value))} onChange={e=>jump(Number(e.target.value))}/>
                  <div className="turn-info">
                    <span aria-live={isPlaying ? 'off' : 'polite'}>{position>=0 ? filteredTranscript[position].timestamp+' · '+filteredTranscript[position].speaker : 'Jump to a line'}</span>
                    <span>{position>=0 ? (position+1)+' / ':''}{filteredTranscript.length} {filteredTranscript.length===1?'line':'lines'}</span>
                  </div>
                </div>}
                {/* Transcript Stream */}
                <div ref={stream} tabIndex={0} role="region" aria-label="Transcript lines" className="transcript-stream max-h-[580px] overflow-y-auto">
                  {filteredTranscript?.length === 0 ? (
                    <div className="text-center py-8 text-xs text-[#8E8E93]">
                      No matching lines. <button className="underline" onClick={()=>{setTranscriptSearch('');setSelectedSpeaker('ALL')}}>Clear filters</button>
                    </div>
                  ) : (
                    filteredTranscript?.map((t, idx) => (
                      <div
                        key={idx} data-current={idx===position} tabIndex={-1}
                        aria-current={idx === position ? 'true' : undefined}
                        className="turn"
                      >
                        <button
                          type="button" disabled={!selectedCall.has_audio}
                          onClick={() => {
                            if (!selectedCall.has_audio) return;
                            setTurn(transcript.indexOf(t));
                            setPlaybackSeconds(t.seconds);
                            if (audioRef.current) {
                              audioRef.current.currentTime = t.seconds;
                              audioRef.current.play().catch(() => setUploadError('Playback unavailable.'));
                            }
                          }}
                          className="turn-time" aria-label={selectedCall.has_audio ? `Play from ${t.timestamp}` : undefined}
                        >
                          {t.timestamp}
                        </button>
                        <div className="turn-content">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-black dark:text-white flex items-center gap-1.5">
                              <span className="speaker-cut" aria-hidden="true" />
                              {highlight(t.speaker)}
                            </span>
                            {onPromoteDecision && t.text.trim() && (
                              <button type="button" className="turn-decision"
                                title="Record decision from this line" aria-label={`Record decision from ${t.timestamp}`}
                                onClick={() => onPromoteDecision({
                                  title: `${selectedCall.client_name} decision`,
                                  category: 'PRODUCT',
                                  context: `${selectedCall.client_name} · ${t.speaker} at ${t.timestamp}`,
                                  source_type: 'CALL',
                                  source_id: selectedCall.call_id,
                                  source_offset: t.timestamp,
                                  source_excerpt: t.text,
                                })}>
                                <Scale size={15} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm text-[#3C3C43] dark:text-[#EBEBF5] leading-relaxed font-sans pl-3.5">
                            {highlight(t.text)}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Right Column: Segmented Tabbed Analytical Inspector (Bug 17) */}
            <div
              className={`lg:col-span-5 space-y-4 ${
                mobileTab === 'transcript' ? 'hidden lg:block' : ''
              }`}
            >
              {/* Segmented Controller Tab Selector */}
              <SegmentedControl
                options={[
                  { value: 'summary', label: 'Summary' },
                  { value: 'specs', label: 'Requests' },
                  {
                    value: 'commitments',
                    label: 'Commitments',
                    badge: selectedCall.commitments.length,
                  },
                ]}
                className="desktop-inspector" value={activeInspectorTab}
                onChange={v=>{setActiveInspectorTab(v);setMobileTab(v)}}
              />

              {/* Tab 1: Executive Summary */}
              {activeInspectorTab === 'summary' && (
                <div className="call-panel rounded-[20px] border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] p-5 space-y-4 shadow-sm animate-fade-in">
                  <div className="text-xs font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider flex items-center justify-between">
                    <span>Executive Summary</span>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                        selectedCall.sentiment === 'URGENT'
                          ? 'bg-[#FF3B30]/[0.12] text-[#9e291d] dark:text-[#ff968b]'
                          : 'bg-black/[0.05] dark:bg-white/[0.08] text-[#3C3C43] dark:text-[#EBEBF5]'
                      }`}
                    >
                      Sentiment: {selectedCall.sentiment}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-black dark:text-white leading-relaxed font-sans">
                    {selectedCall.summary}
                  </p>
                  {onOpenDecision && <section aria-label="Decisions from this call" className="space-y-2 border-t border-[var(--line)] pt-3">
                    <h3 className="text-sm font-semibold">Decisions from this call</h3>
                    {!decisionLoad || decisionLoad.callId !== callId ? <p role="status" className="text-xs">Loading decisions…</p>
                      : !decisionLoad.decisions ? <div className="flex flex-wrap items-center gap-2">
                        <p role="alert" className="text-xs">Could not load decisions for this call.</p>
                        <Button size="sm" onClick={() => { setDecisionLoad(undefined); setDecisionRetry(value => value + 1); }}>Retry decisions</Button>
                      </div> : !decisionLoad.decisions.length ? <p className="text-xs text-[var(--subtle)]">No decisions recorded from this call.</p>
                      : <ul className="space-y-2">
                        {decisionLoad.decisions.map(decision => {
                          const tasks = actionItems.filter(task => task.source_type === 'DECISION' && task.source_id === decision.id);
                          const done = tasks.filter(task => task.status === 'DONE').length;
                          return <li key={decision.id}>
                            <button type="button" onClick={() => onOpenDecision(decision.id)}
                              className="w-full rounded-lg border border-[var(--line)] p-2.5 text-start hover:bg-[var(--rail)]">
                              <span className="block text-sm font-medium">{decision.title}</span>
                              <span className="block text-xs text-[var(--subtle)]">
                                {decision.lifecycle_status || 'ACTIVE'}
                                {decision.source_offset && <> · {decision.source_offset}</>}
                                {tasksReady && <> · {tasks.length ? `${done}/${tasks.length} follow-ups done` : 'No follow-up tasks'}</>}
                              </span>
                            </button>
                          </li>;
                        })}
                      </ul>}
                  </section>}
                </div>
              )}

              {/* Tab 2: Requests */}
              {activeInspectorTab === 'specs' && (
                <div className="call-panel rounded-[20px] border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] p-5 space-y-4 shadow-sm animate-fade-in">
                  {/* Pain Points */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider">
                      Unfiltered Customer Pain Points
                    </div>
                    {selectedCall.pain_points.length === 0 ? (
                      <p className="text-xs text-[#8E8E93] italic">No customer pain points detected.</p>
                    ) : (
                      <ul className="space-y-2 text-xs text-black dark:text-white">
                        {selectedCall.pain_points.map((pp, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="text-[#9e291d] dark:text-[#ff968b] font-bold text-sm leading-none">•</span>
                            <span className="leading-snug">{pp}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Feature Requests */}
                  <div className="pt-3 border-t border-black/[0.08] dark:border-white/[0.08] space-y-2">
                    <div className="text-xs font-semibold text-[#6E6E73] dark:text-[#8E8E93] uppercase tracking-wider">
                      Requested Features & Constraints
                    </div>
                    {selectedCall.feature_requests.length === 0 ? (
                      <p className="text-xs text-[#8E8E93] italic">No specific feature requests identified.</p>
                    ) : (
                      <ul className="space-y-2 text-xs text-black dark:text-white">
                        {selectedCall.feature_requests.map((fr, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="text-[#0071E3] dark:text-[#0A84FF] font-bold text-sm leading-none">•</span>
                            <span className="leading-snug">{fr}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 3: Explicit Verbal Commitments */}
              {activeInspectorTab === 'commitments' && (
                <div className="call-panel rounded-[20px] border border-black/[0.12] dark:border-white/[0.16] bg-white dark:bg-[#1C1C1E] p-5 space-y-3.5 shadow-sm animate-fade-in">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-black dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                      <FileCheck className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />
                      <span>Commitments ({selectedCall.commitments.length})</span>
                    </div>
                  </div>

                  {selectedCall.commitments.length === 0 ? (
                    <p className="text-xs text-[#8E8E93] italic py-2">
                      No verbal commitments flagged in this call.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedCall.commitments.map((comm, idx) => {
                        const reviewResult = selectedCall.commitment_reviews?.[idx];
                        const dismissed = reviewResult === null;
                        const legacyMatches = reviewResult === undefined
                          ? linkedTasks.filter(task => task.description === comm && !reviewedTaskIds.has(task.id))
                          : [];
                        const task = reviewResult
                          ? linkedTasks.find(item => item.id === reviewResult)
                          : legacyMatches.length === 1 && selectedCall.commitments.indexOf(comm) === selectedCall.commitments.lastIndexOf(comm)
                            ? legacyMatches[0] : undefined;
                        const taskWasCreated = Boolean(reviewResult) || legacyMatches.length > 0;
                        const sourceIndex = commitmentSource(comm);
                        const source = transcript[sourceIndex];
                        const isLinked = linkedCommitment?.callId === selectedCall.call_id && linkedCommitment.index === idx;
                        return (
                          <div
                            key={idx}
                            className="commitment-entry"
                            ref={isLinked ? commitmentRow : undefined}
                            tabIndex={isLinked ? -1 : undefined}
                            aria-current={isLinked ? 'true' : undefined}
                          >
                            <p className="text-xs text-black dark:text-white font-medium leading-snug">
                              {comm}
                            </p>
                            <div className="commitment-actions">
                            {source && <button type="button" className="commitment-source" onClick={() => openTranscriptSource(sourceIndex)}>
                              View transcript <span>{source.timestamp}</span>
                            </button>}
                            {task ? <>
                              <Button size="sm" onClick={() => onOpenTask(task.id)}>Open task</Button>
                              <span className="text-xs text-[var(--subtle)]">
                                {taskStatus[task.status]} · {task.owner?.trim() || 'Unassigned'}
                              </span>
                            </> : dismissed ? <span className="text-xs text-[var(--subtle)]">Dismissed</span>
                              : taskWasCreated ? <span className="text-xs text-[var(--subtle)]">
                                {tasksReady ? 'Task unavailable' : 'Task created'}
                              </span>
                              : selectedCall.commitment_reviews && <Button size="sm" icon={<Plus size={14} />}
                                onClick={() => openCommitmentReview(selectedCall.call_id, idx, comm)}>
                                Review commitment
                              </Button>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <Dialog isOpen={Boolean(review)} title="Review commitment" onClose={() => { if (!savingReview) setReview(null); }}>
        {review && <form className="space-y-4" onSubmit={event => { event.preventDefault(); void saveReview('approve'); }}>
          <blockquote className="border-l-2 border-[var(--line)] pl-3 text-sm text-[var(--subtle)]">{review.original}</blockquote>
          <label className="block text-sm">Task description
            <textarea className="mt-1 block w-full rounded-lg border border-[var(--line)] bg-[var(--stock)] p-2" required maxLength={2000} value={review.description}
              onChange={event => setReview({ ...review, description: event.target.value })}/>
          </label>
          <label className="block text-sm">Owner
            <input className="mt-1 block w-full rounded-lg border border-[var(--line)] bg-[var(--stock)] p-2" placeholder="Unassigned" maxLength={160} value={review.owner}
              onChange={event => setReview({ ...review, owner: event.target.value })}/>
          </label>
          <label className="block text-sm">Due date
            <input className="mt-1 block w-full rounded-lg border border-[var(--line)] bg-[var(--stock)] p-2" type="date" value={review.due}
              onChange={event => setReview({ ...review, due: event.target.value })}/>
          </label>
          {reviewError && <p role="alert">{reviewError}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" disabled={savingReview} onClick={() => void saveReview('dismiss')}>Dismiss suggestion</Button>
            <Button type="submit" disabled={savingReview || !review.description.trim()}>Approve and create task</Button>
          </div>
        </form>}
      </Dialog>

      {/* Interactive Task Pruning Modal (Bug 19) */}
      <Dialog
        isOpen={Boolean(deleteModalOpen && selectedCall)}
        onClose={() => setDeleteModalOpen(false)}
        title="Delete Call Recording"
        description={
          selectedCall
            ? `${selectedCall.client_name}${selectedCall.audio_duration_seconds > 0 ? ` · ${formatSeconds(selectedCall.audio_duration_seconds)}` : ''}`
            : undefined
        }
        width="max-w-lg"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDeleteModalOpen(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={isDeleting}
              onClick={handleDeleteConfirm}
              className="bg-[#FF3B30] hover:bg-[#D70015] text-white border-none"
            >
              {selectedDeleteTaskIds.length > 0
                ? `Delete call & (${selectedDeleteTaskIds.length}) Task(s)`
                : 'Delete call Only'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-[12px] bg-[#FF3B30]/[0.08] border border-[#FF3B30]/[0.20] text-xs text-[#9e291d] dark:text-[#ff968b] leading-relaxed">
            <strong>Permanent Deletion:</strong> This action permanently removes the raw audio recording and detaches its graph relations in Kùzu.
            Please select which extracted Action Hub tasks should be deleted alongside the recording. Deselected tasks will remain safely preserved in Action Hub.
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#6E6E73] dark:text-[#8E8E93] pb-1 border-b border-black/[0.08] dark:border-white/[0.08]">
              <span>Extracted Action Hub Tasks ({linkedTasks.length})</span>
              <button
                type="button"
                onClick={() => {
                  const allIds = linkedTasks.map(item => item.id);
                  if (selectedDeleteTaskIds.length === allIds.length) {
                    setSelectedDeleteTaskIds([]);
                  } else {
                    setSelectedDeleteTaskIds(allIds);
                  }
                }}
                className="text-[#0071E3] dark:text-[#0A84FF] font-medium hover:underline text-[11px]"
              >
                {selectedDeleteTaskIds.length === linkedTasks.length ? 'Deselect All' : 'Select All'}
              </button>
            </div>

            {linkedTasks.length === 0 ? (
              <p className="text-xs text-[#8E8E93] italic py-2">
                No Action Hub tasks were extracted from this call.
              </p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {linkedTasks.map(({id: taskId, description: comm}) => {
                  const isChecked = selectedDeleteTaskIds.includes(taskId);
                  return (
                    <label
                      key={taskId}
                      className="flex items-start gap-2.5 p-2.5 rounded-[10px] bg-black/[0.03] dark:bg-white/[0.04] cursor-pointer hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedDeleteTaskIds((prev) => [...prev, taskId]);
                          } else {
                            setSelectedDeleteTaskIds((prev) => prev.filter((id) => id !== taskId));
                          }
                        }}
                        className="mt-0.5 rounded text-[#FF3B30] focus:ring-[#FF3B30]"
                      />
                      <div className="text-xs leading-snug">
                        <span className="font-mono text-[10px] text-[#8E8E93] block">{taskId}</span>
                        <span className="text-black dark:text-white font-medium">{comm}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Dialog>
    </div>
  );
};
