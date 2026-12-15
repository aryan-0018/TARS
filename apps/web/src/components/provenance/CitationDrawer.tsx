import React from 'react';
import { Drawer } from '../primitives/Drawer';
import { Button } from '../primitives/Button';
import { SearchCitation } from '../../types/contracts';
import { FileText, Copy, Check, Scale } from 'lucide-react';
import { useState } from 'react';
import type { DecisionDraft } from '../../state/useNavigationStore';

interface CitationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  citation: SearchCitation | null;
  onPromoteDecision?: (draft: DecisionDraft) => void;
}

export const CitationDrawer: React.FC<CitationDrawerProps> = ({
  isOpen,
  onClose,
  citation,
  onPromoteDecision,
}) => {
  const [copied, setCopied] = useState(false);

  const [failed,setFailed]=useState(false);
  if (!citation) return null;

  const handleCopy = async () => {
    setFailed(false);
    try {await navigator.clipboard.writeText(`"${citation.snippet}" — ${citation.doc_title}, Page ${citation.page_number}`);
    }catch{setFailed(true);return}
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="Source excerpt"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onPromoteDecision && (
            <Button
              variant="secondary"
              type="button"
              icon={<Scale size={15} aria-hidden="true" />}
              onClick={() => {
                onPromoteDecision({
                  title: `Decision from ${citation.doc_title}`,
                  category: 'STRATEGY',
                  context: `Grounded in ${citation.doc_title} (Page ${citation.page_number}).`,
                  chosen_option: '',
                  source_type: 'DOC',
                  source_id: citation.doc_id,
                  source_offset: `Page ${citation.page_number}`,
                  source_excerpt: citation.snippet,
                });
              }}
            >
              Record decision
            </Button>
          )}
          <Button
            onClick={handleCopy}
            type="button"
            icon={copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          >
            <span aria-live="polite">{copied ? 'Copied' : 'Copy citation'}</span>
          </Button>
        </div>
      }
    >
      <article className="source-paper">
        <div className="source-location"><FileText size={16} aria-hidden="true" /> Page {citation.page_number}</div>
        <h3>{citation.doc_title}</h3>
        {citation.section_heading && <p className="source-section">{citation.section_heading}</p>}
        <blockquote>{citation.snippet}</blockquote>
        {failed && <p role="alert">Clipboard unavailable. Select the excerpt above to copy it manually.</p>}
      </article>
    </Drawer>
  );
};
