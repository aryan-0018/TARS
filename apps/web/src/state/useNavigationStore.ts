import { useState, useCallback } from 'react';
import { WorkspaceId, SearchCitation } from '../types/contracts';

export type CallSource = { id: string; offset: string; excerpt?: string } | {
  id: string;
  commitment: { index: number; text: string; inspectOnly?: boolean };
};

export interface DecisionDraft {
  title: string;
  category?: 'STRATEGY' | 'ENGINEERING' | 'SECURITY' | 'PRODUCT';
  context?: string;
  chosen_option?: string;
  source_type?: string;
  source_id?: string;
  source_offset?: string;
  source_excerpt?: string;
}

export function useNavigationStore() {
  const [workspace, setWorkspace] = useState<WorkspaceId>('knowledge');
  const [actionHubOpen, setActionHubOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [citationState, setCitationState] = useState<{ open: boolean; citation: SearchCitation | null }>({
    open: false,
    citation: null,
  });
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [callSource, setCallSource] = useState<CallSource | null>(null);
  const [activeDecisionId, setActiveDecisionId] = useState<string | null>(null);
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null);
  const [decisionDraft, setDecisionDraft] = useState<DecisionDraft | null>(null);

  const openCitation = useCallback((citation: SearchCitation) => {
    setCitationState({ open: true, citation });
  }, []);

  const closeCitation = useCallback(() => {
    setCitationState((prev) => ({ ...prev, open: false }));
  }, []);

  const openDecisionDraft = useCallback((draft: DecisionDraft) => {
    setDecisionDraft(draft);
    setCitationState((prev) => ({ ...prev, open: false }));
    setActionHubOpen(false);
    setWorkspace('decisions');
  }, []);

  const navigateToSource = useCallback((sourceType: string, sourceId: string, offset?: string) => {
    const norm = sourceType.toUpperCase();
    if (norm === 'CALL' || norm === 'CLIENT_CALL') {
      setActiveCallId(sourceId);
      setCallSource(offset ? { id: sourceId, offset } : null);
      setWorkspace('calls');
    } else if (norm === 'DECISION') {
      setActiveDecisionId(sourceId);
      setWorkspace('decisions');
    } else if (norm === 'ARCHITECTURE') {
      setActiveFindingId(sourceId);
      setWorkspace('architecture');
    } else if (norm === 'CHAT' || norm === 'THINK_TANK') {
      setWorkspace('thinktank');
    } else if (norm === 'DOC') {
      setWorkspace('knowledge');
    }
    setActionHubOpen(false);
  }, []);

  return {
    workspace,
    setWorkspace,
    actionHubOpen,
    setActionHubOpen,
    moreSheetOpen,
    setMoreSheetOpen,
    citationState,
    openCitation,
    closeCitation,
    activeCallId,
    setActiveCallId,
    callSource,
    setCallSource,
    activeDecisionId,
    setActiveDecisionId,
    activeFindingId,
    setActiveFindingId,
    decisionDraft,
    setDecisionDraft,
    openDecisionDraft,
    navigateToSource,
  };
}
