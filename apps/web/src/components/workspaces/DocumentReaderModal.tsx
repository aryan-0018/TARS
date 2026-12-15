import { Search, MessageSquare, ArrowUp } from 'lucide-react';
import {useModal} from '../primitives/useModal';
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Download,
  Copy,
  Shield,
  X,
  ZoomIn,
  ZoomOut,
  Check,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Eye,
  Code,
  ExternalLink,
} from 'lucide-react';
import { Button } from '../primitives/Button';

interface DocumentReaderModalProps {
  isOpen: boolean;
  initialQuery:string;
  preferText?: boolean;
  onAsk:()=>void;
  onClose: () => void;
  docTitle: string;
  department: string;
  clearance: string;
  content: string;
  pageCount?: number;
  chunkCount?: number;
}

export const DocumentReaderModal: React.FC<DocumentReaderModalProps> = ({
  isOpen, initialQuery,onAsk,
  preferText,
  onClose,
  docTitle,
  department,
  clearance,
  content,
  pageCount,
  chunkCount,
}) => {
  content=content||'';
  const isPdf = docTitle.toLowerCase().endsWith('.pdf') || content.trim().startsWith('%PDF');
  const [viewMode, setViewMode] = useState<'pdf' | 'text'>(isPdf ? 'pdf' : 'text');
  const [zoom, setZoom] = useState<number>(100);

  const [copied, setCopied] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<boolean>(false);

  const pdfUrl = `/api/ingestion/documents/${encodeURIComponent(docTitle)}/file`;

  useEffect(() => {
    setViewMode(isPdf && !preferText ? 'pdf' : 'text');
    setZoom(100);

  }, [docTitle, isPdf, isOpen, preferText]);

  // Load PDF into a resilient local Blob URL
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (isOpen && isPdf) {
      setPdfLoading(true);
      setPdfError(false);

      const loadPdf = async () => {
        try {
          const res = await fetch(pdfUrl);
          if (!res.ok) {
            throw new Error(`Server returned ${res.status}`);
          }
          const blob = await res.blob();
          if (active) {
            // Ensure the blob is tagged as application/pdf
            const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
            const url = URL.createObjectURL(pdfBlob);
            createdUrl = url;
            setPdfBlobUrl(url);
            setPdfLoading(false);
            return;
          }
        } catch (fetchErr) {
          // If remote fetch fails, check if content has raw PDF bytes or base64
          if (content && content.trim().startsWith('%PDF')) {
            try {
              const len = content.length;
              const bytes = new Uint8Array(len);
              for (let i = 0; i < len; i++) {
                bytes[i] = content.charCodeAt(i) & 0xff;
              }
              const fallbackBlob = new Blob([bytes], { type: 'application/pdf' });
              if (active) {
                const url = URL.createObjectURL(fallbackBlob);
                createdUrl = url;
                setPdfBlobUrl(url);
                setPdfLoading(false);
                return;
              }
            } catch (fallbackErr) {
              console.warn('Fallback PDF synthesis failed:', fallbackErr);
            }
          }

          if (active) {
            setPdfError(true);
            setPdfLoading(false);
          }
        }
      };

      loadPdf();
    } else {
      setPdfBlobUrl(null);
      setPdfLoading(false);
      setPdfError(false);
    }

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [isOpen, isPdf, pdfUrl, content]);


  const panel = useModal(isOpen,onClose);
  const paper=React.useRef<HTMLDivElement>(null);
  const search=React.useRef<HTMLInputElement>(null);
  const [query,setQuery]=useState('');
  const [cursor,setCursor]=useState(0);
  const [progress,setProgress]=useState(0);
  const [copyError,setCopyError]=useState(false);
  const text=content.startsWith('%PDF')?'':content;
  const term=query.trim();
  const lines=React.useMemo(()=>text.split(/\r?\n/).map((line,i)=>{
    const heading=/^(#{1,4})\s+(.+)/.exec(line);
    return {i,level:heading?.[1].length||0,line:heading?.[2]||line};
  }),[text]);
  const outline=React.useMemo(()=>lines.filter(l=>l.level),[lines]);
  const matches=React.useMemo(()=>{
    if(!term)return [];
    const lower=term.toLowerCase();
    return lines.filter(l=>l.line.toLowerCase().includes(lower)).map(l=>l.i);
  },[lines,term]);
  const selected=matches[cursor];
  const go=(i:number)=>paper.current?.querySelector('[data-line="'+i+'"]')?.scrollIntoView({block:'center'});
  const next=(step:number)=>{if(matches.length)setCursor(n=>(n+step+matches.length)%matches.length)};
  useEffect(()=>{
    if(!isOpen)return;
    setQuery(initialQuery&&text.toLowerCase().includes(initialQuery.toLowerCase())?initialQuery:'');
    setCursor(0);setProgress(0);setCopied(false);setCopyError(false);
    paper.current?.scrollTo(0,0);
  },[docTitle,isOpen,initialQuery,text]);
  useEffect(()=>{if(selected!==undefined&&viewMode==='text')go(selected)},[selected,viewMode,isOpen,term]);
  if(!isOpen)return null;
  const download=()=>{
    const a=document.createElement('a');
    const local=!isPdf;
    a.href=local?URL.createObjectURL(new Blob([text],{type:'text/plain'})):pdfBlobUrl||pdfUrl;
    a.download=!local||/\.(md|txt)$/i.test(docTitle)?docTitle:docTitle+'.txt';
    a.click();
    if(local)setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  const renderLine=(line:string)=>{
    if(!term)return line;
    const lower=line.toLowerCase(),word=term.toLowerCase(),parts:React.ReactNode[]=[];
    let start=0;
    for(let i=lower.indexOf(word);i>=0;i=lower.indexOf(word,start)){
      parts.push(line.slice(start,i),<mark key={i}>{line.slice(i,i+term.length)}</mark>);start=i+word.length;
    }
    return <>{parts}{line.slice(start)}</>;
  };
  return createPortal(<div className="desk-veil" onClick={onClose}>
    <div className="reader-window" ref={panel} role="dialog" aria-modal="true" aria-label={docTitle} tabIndex={-1} onClick={e=>e.stopPropagation()}
      onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='f'&&viewMode==='text'){e.preventDefault();search.current?.select()}}}>
      <header><FileText size={19}/><strong title={docTitle}>{docTitle}</strong>
        <button onClick={onAsk} aria-label="Ask about document" title="Ask about document"><MessageSquare size={16}/><span>Ask TARS</span></button>
        <button disabled={!text} title="Copy text" aria-label="Copy text" onClick={async()=>{
          try {await navigator.clipboard.writeText(text);setCopied(true);setCopyError(false);setTimeout(()=>setCopied(false),1800)}
          catch{setCopyError(true)}
        }}>{copied?<Check size={17}/>:<Copy size={17}/>}</button>
        <button title={isPdf?'Download PDF':'Download text'} aria-label="Download document" onClick={download}><Download size={17}/></button>
        <button aria-label="Close document" onClick={onClose}><X size={19}/></button>
      </header>
      {copyError&&<p role="alert">Clipboard unavailable. Select and copy the text manually.</p>}
      <div className="reading-tools">
        {isPdf&&<button onClick={()=>setViewMode(viewMode==='text'?'pdf':'text')}>{viewMode==='text'?'PDF':'Text'}</button>}
        {viewMode==='text'&&<>
          {outline.length>1&&<select className="mobile-outline" aria-label="Jump to heading" value="" onChange={e=>go(Number(e.target.value))}>
            <option value="" disabled>Contents</option>{outline.map(l=><option value={l.i} key={l.i}>{l.line}</option>)}
          </select>}
          <label><Search size={16}/><input ref={search} type="search" value={query} aria-label="Find in document" placeholder="Find in document" onChange={e=>{setQuery(e.target.value);setCursor(0)}} onKeyDown={e=>{
            if(e.key==='Enter')next(e.shiftKey?-1:1);
            if(e.key==='Escape'&&query){e.preventDefault();setQuery('')}
          }}/></label>
          {term&&<><small role="status">{matches.length?cursor+1+' / '+matches.length:'No results'}</small>
            <button aria-label="Previous matching line" disabled={!matches.length} onClick={()=>next(-1)}><ChevronLeft size={16}/></button>
            <button aria-label="Next matching line" disabled={!matches.length} onClick={()=>next(1)}><ChevronRight size={16}/></button></>}
          <div className="reader-size"><button aria-label="Smaller text" disabled={zoom<=80} onClick={()=>setZoom(z=>z-10)}><ZoomOut size={16}/></button>
            <button aria-label="Reset text size" onClick={()=>setZoom(100)}>{zoom}%</button>
            <button aria-label="Larger text" disabled={zoom>=160} onClick={()=>setZoom(z=>z+10)}><ZoomIn size={16}/></button></div>
        </>}
      </div>
      {viewMode==='pdf'?pdfLoading?<p role="status">Opening PDF…</p>:pdfError||!pdfBlobUrl?<p>PDF preview unavailable. <button onClick={()=>setViewMode('text')}>Read extracted text</button></p>:
        <iframe title={docTitle} src={pdfBlobUrl}/>:
        <div className="reader-body">
          {outline.length>1&&<nav aria-label="Contents"><span className="section-label">Contents</span>
            {outline.map(l=><button key={l.i} style={{paddingLeft:(l.level-1)*10}} onClick={()=>go(l.i)}>{l.line}</button>)}</nav>}
          <div ref={paper} className="reader-scroll" tabIndex={0} role="region" aria-label="Document text" onScroll={e=>{
            const el=e.currentTarget;setProgress(Math.round(100*el.scrollTop/Math.max(1,el.scrollHeight-el.clientHeight)));
          }}>
            <article style={{fontSize:17*zoom/100}}>
              {!text&&<p>No extracted text is available for this document.</p>}
              {lines.map(l=>React.createElement(l.level?'h'+Math.min(6,l.level+1):'p',
                {key:l.i,'data-line':l.i,'data-selected':selected===l.i,className:l.line.startsWith('|')?'table-line':''},renderLine(l.line)))}
            </article>
          </div>
        </div>}
      <footer><span>{[department,clearance?.replace(/_/g,' '),pageCount&&pageCount+(pageCount===1?' page':' pages'),chunkCount&&chunkCount+(chunkCount===1?' section':' sections')].filter(Boolean).join(' · ')}</span>
        {viewMode==='text'&&<button onClick={()=>paper.current?.scrollTo(0,0)} aria-label="Back to top">{progress>0?progress+'%':'Top'} <ArrowUp size={14}/></button>}
        <i style={{width:(viewMode==='text'?progress:0)+'%'}}/>
      </footer>
    </div></div>,document.body);
};
