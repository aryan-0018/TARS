import { createPortal } from 'react-dom';
import { Pin, PinOff, X as CloseFind, History, SquarePen, ArrowUp, CornerDownLeft, ArrowUpRight } from 'lucide-react';
import { Mark } from '../primitives/Mark';
import { Download, BookOpen, Handshake, ChartNoAxesCombined, Waypoints } from 'lucide-react';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { PageHeader } from '../layout/PageHeader';
import { Surface } from '../primitives/Surface';
import { Button } from '../primitives/Button';
import { Skeleton } from '../primitives/Skeleton';
import { Spinner } from '../primitives/Spinner';
import { EmptyState } from '../primitives/EmptyState';
import { SegmentedControl } from '../primitives/SegmentedControl';
import { Dialog } from '../primitives/Dialog';
import { DocumentReaderModal } from './DocumentReaderModal';
import { SearchCitation, UserRole, ChatSessionDTO, ChatMessageDTO, ChatAttachment } from '../../types/contracts';
import { knowledgeChatApi } from '../../services/knowledgeChatApi';
import { ingestionApi } from '../../services/ingestionApi';
import { useSessionStore } from '../../state/useSessionStore';
import { realtimeBus } from '../../services/realtime';
import {
  Search,
  FileText,
  UploadCloud,
  Sparkles,
  ArrowRight,
  Copy,
  Check,
  Eye,
  ChevronLeft,
  ChevronRight,
  Plus,
  MessageSquare,
  MoreVertical,
  Edit2,
  Trash2,
  Trash,
  RotateCcw,
  Paperclip,
  Send,
  Shield,
  Layers,
  HelpCircle,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';

interface KnowledgeWorkspaceProps {
  selectedDoc: string | null;
  documentExcerpt?: string;
  onDocOpened: () => void;
  onOpenCitation: (citation: SearchCitation) => void;
  userRole: UserRole;
  clearance: string;
}

const FormattedAnswer: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let currentList: React.ReactNode[] = [];
  let listType: 'ol' | 'ul' | null = null;

  const renderInline = (text: string) => {
    const parts = text.split(/(\*\*.*?\*\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={i} className="font-semibold text-black dark:text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return part;
    });
  };

  const flushList = (keyPrefix: string | number) => {
    if (currentList.length > 0 && listType) {
      if (listType === 'ol') {
        elements.push(
          <ol key={`list-${keyPrefix}`} className="space-y-2.5 my-3 list-none">
            {currentList}
          </ol>
        );
      } else {
        elements.push(
          <ul key={`list-${keyPrefix}`} className="space-y-1.5 my-2 list-none pl-2">
            {currentList}
          </ul>
        );
      }
      currentList = [];
      listType = null;
    }
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList(idx);
      return;
    }

    const numMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)/);

    if (numMatch) {
      if (listType !== 'ol') flushList(idx);
      listType = 'ol';
      currentList.push(
        <li key={idx} className="flex items-start gap-2.5 text-[14px] sm:text-[14.5px] text-[#1D1D1F] dark:text-[#F5F5F7] leading-relaxed">
          <span className="flex items-center justify-center w-5 h-5 rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-[11px] font-bold text-black dark:text-white shrink-0 mt-0.5">
            {numMatch[1]}
          </span>
          <div className="flex-1 space-y-1">{renderInline(numMatch[2])}</div>
        </li>
      );
    } else if (bulletMatch) {
      if (listType !== 'ul') flushList(idx);
      listType = 'ul';
      currentList.push(
        <li key={idx} className="flex items-start gap-2.5 text-[14px] sm:text-[14.5px] text-[#3A3A3C] dark:text-[#D1D1D6] leading-relaxed pl-2">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--spot)] shrink-0 mt-2" />
          <div className="flex-1">{renderInline(bulletMatch[1])}</div>
        </li>
      );
    } else {
      flushList(idx);
      if (trimmed.startsWith('### ')) {
        elements.push(
          <h4 key={idx} className="text-[15px] font-semibold text-black dark:text-white mt-4 mb-1">
            {renderInline(trimmed.slice(4))}
          </h4>
        );
      } else if (trimmed.startsWith('## ')) {
        elements.push(
          <h3 key={idx} className="text-[16px] font-bold text-black dark:text-white mt-4 mb-2">
            {renderInline(trimmed.slice(3))}
          </h3>
        );
      } else {
        elements.push(
          <p key={idx} className="text-[14px] sm:text-[14.5px] text-[#1D1D1F] dark:text-[#F5F5F7] leading-relaxed">
            {renderInline(trimmed)}
          </p>
        );
      }
    }
  });

  flushList('final');
  return <div className="space-y-3">{elements}</div>;
};

export const KnowledgeWorkspace: React.FC<KnowledgeWorkspaceProps> = ({
  onOpenCitation, selectedDoc, documentExcerpt, onDocOpened,
  userRole,
  clearance,
}) => {
  const { profile } = useSessionStore();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rail,setRail] = useState<HTMLElement|null>(null);
  useEffect(()=>setRail(document.getElementById('rail-history')),[]);

  // Resolve consistent sovereign user ID for strict isolation
  const effectiveUserId = useMemo(() => {
    if (profile?.id) return profile.id;
    const name = profile?.name?.toLowerCase() || '';
    if (name.includes('alex')) return 'usr-alex';
    if (name.includes('chloe')) return 'usr-chloe';
    if (name.includes('elena')) return 'usr-elena';
    if (name.includes('marcus')) return 'usr-marcus';
    if (name.includes('sarah')) return 'usr-sarah';
    if (name.includes('liam')) return 'usr-liam';
    return 'usr-alex';
  }, [profile]);

  const [activeView, setActiveView] = useState<'chat' | 'lake'>('chat');

  // Chat Sessions & Messages State
  const [chats, setChats] = useState<ChatSessionDTO[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyPreview, setReplyPreview] = useState<{ chatId: string; text: string } | null>(null);
  const draftKey = `tars-draft:${effectiveUserId}:${activeChatId || 'new'}`;
  const [drafts, setDrafts] = useState<Record<string,string>>({});
  const inputMessage = drafts[draftKey] ?? sessionStorage.getItem(draftKey) ?? '';
  const setInputMessage = (value: string) => {
    setDrafts(prev => ({...prev, [draftKey]: value}));
    if (value) sessionStorage.setItem(draftKey, value);
    else sessionStorage.removeItem(draftKey);
  };
  const currentChat = useRef(activeChatId);
  currentChat.current = activeChatId;
  const pinKey='tars:pins:'+effectiveUserId;
  const lastKey='tars:last-chat:'+effectiveUserId;
  const [pinned,setPinned]=useState<string[]>(()=>{
    try {
      const ids=JSON.parse(localStorage.getItem(pinKey)||'[]');
      return Array.isArray(ids)?ids.filter(id=>typeof id==='string'):[];
    } catch {return []}
  });
  const savePins=(ids:string[])=>{
    setPinned(ids);
    try {localStorage.setItem(pinKey,JSON.stringify(ids))}
    catch {setUploadError('Pins are only available until you leave this page.')}
  };
  useEffect(()=>{if(activeChatId)sessionStorage.setItem(lastKey,activeChatId)},[activeChatId,lastKey]);
  const [historyFailed,setHistoryFailed]=useState(false);
  const [messageFailed,setMessageFailed]=useState(false);
  const [reloadHistory,retryHistory]=React.useReducer(n=>n+1,0);
  const [reloadMessage,retryMessage]=React.useReducer(n=>n+1,0);
  const [chatSearch, setChatSearch] = useState('');

  // UI Interactive States
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [menuOpenChatId, setMenuOpenChatId] = useState<string | null>(null);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [chatToDelete, setChatToDelete] = useState<ChatSessionDTO | null>(null);
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [chatToClear, setChatToClear] = useState<ChatSessionDTO | null>(null);

  // Ingestion & Upload State
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileUploadMapRef = useRef<Map<string, File>>(new Map());

  // Lake Documents State
  const [lakeDocuments, setLakeDocuments] = useState<any[]>([]);
  const [lakeDepartment, setLakeDepartment] = useState<string>('ALL');
  const [order,setOrder]=useState('recent');
  const [catalogState,setCatalogState]=useState<'loading'|'ready'|'failed'>('loading');
  const catalogRequest=useRef(0);
  const [lakeSearch, setLakeSearch] = useState<string>('');
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Document Reader modal state
  const [readerModal, setReaderModal] = useState<{
    evidenceQuery?: string;
    open: boolean;
    title: string;
    department: string;
    clearance: string;
    content: string;
    pageCount?: number;
    chunkCount?: number;
  }>({
    open: false,
    title: '',
    department: '',
    clearance: '',
    content: '',
  });

  const [finding,setFinding]=useState(false);
  const [phrase,setPhrase]=useState('');
  const [cursor,setCursor]=useState(0);
  const results=useMemo(()=>phrase.trim()?messages.filter(m=>
    m.content?.toLowerCase().includes(phrase.toLowerCase().trim())
  ):[],[messages,phrase]);
  const currentMatch=finding ? results[cursor]?.id : undefined;
  const matchRef=useRef<HTMLDivElement>(null);
  const findButton=useRef<HTMLButtonElement>(null);
  const closeFind=()=>{setFinding(false);setPhrase('');setCursor(0);findButton.current?.focus()};
  const moveMatch=(step:number)=>{if(results.length)setCursor(n=>(n+step+results.length)%results.length)};
  useEffect(()=>{setFinding(false);setPhrase('');setCursor(0)},[activeChatId,activeView]);
  useEffect(()=>{if(currentMatch)matchRef.current?.scrollIntoView({block:'center',behavior:'instant'})},[currentMatch,results]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(() => {
    const input = composerInputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 126) + 'px';
  }, [inputMessage, activeView]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (!finding) scrollToBottom();
  }, [messages, sending]);
  useEffect(() => {
    const end = messagesEndRef.current;
    if (!finding && replyPreview?.chatId === activeChatId && end && end.getBoundingClientRect().bottom < window.innerHeight + 64) {
      end.scrollIntoView({ behavior: 'instant', block: 'nearest' });
    }
  }, [activeChatId, finding, replyPreview]);

  useEffect(() => {
    if (!selectedDoc) return;
    const doc = lakeDocuments.find(d => d.doc_id === selectedDoc);
    if (!doc) {
      if(catalogState!=='loading'){
        setActiveView('lake');
        setUploadError('This document is unavailable. Refresh the library or check your profile.');
        onDocOpened();
      }
      return;
    }
    setActiveView('lake');
    const content = doc.content || doc.preview || '';
    const excerptLines = documentExcerpt?.split(/\r?\n/)
      .map(line => line.trim().replace(/^(?:…|\.{3})\s*|\s*(?:…|\.{3})$/g, ''))
      .filter(Boolean) ?? [];
    const lowerContent = content.toLowerCase();
    const matchingLine = excerptLines.find(line => {
      const term = line.toLowerCase();
      const first = lowerContent.indexOf(term);
      return first >= 0 && first === lowerContent.lastIndexOf(term);
    });
    setReaderModal({ open: true, title: doc.filename, content, evidenceQuery: documentExcerpt ? matchingLine ?? '' : undefined,
      clearance: doc.clearance, department: doc.department, chunkCount: doc.chunk_count, pageCount: doc.page_count });
    onDocOpened();
  }, [selectedDoc,documentExcerpt,lakeDocuments,catalogState,onDocOpened]);

  // Fetch Lake Documents Catalog
  const fetchLakeDocuments = async () => {
    const request=++catalogRequest.current;
    try {
      const docs=await ingestionApi.getLakeDocuments(undefined,true);
      if(request!==catalogRequest.current)return;
      setLakeDocuments(docs);setCatalogState('ready');
    } catch {
      if(request===catalogRequest.current)setCatalogState('failed');
    }
  };

  useEffect(() => {
    fetchLakeDocuments();
    const unsub = realtimeBus.subscribe((evt) => {
      if (
        evt.event === 'DOCUMENT_INGESTED' || evt.event === 'DOCUMENT_UPLOADED' ||
        evt.event === 'DOCUMENT_PROCESSED' ||
        evt.event === 'DROP_EVENT' ||
        evt.event === 'CALL_DELETED'
      ) {
        fetchLakeDocuments();
      }
    });
    return unsub;
  }, [uploadSuccess]);

  // Fetch Chats for current user
  const [engine, setEngine] = useState('Checking local services…');
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const res = await fetch('/api/core/system/status');
        if (!res.ok) throw new Error();
        const info = await res.json();
        if (active) setEngine(info.ollama === 'ONLINE' ? 'Ollama online' : 'Ollama offline');
      } catch {
        if (active) setEngine('Gateway unavailable');
      }
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    let active = true;
    setHistoryFailed(false);
    setLoadingChats(true);
    knowledgeChatApi.listChats(effectiveUserId).then(list => {
      if (!active) return;
      setChats(list);
      const last=sessionStorage.getItem(lastKey);
      setActiveChatId(list.find(c=>c.id===last)?.id??list[0]?.id??null);
    }).catch(() => {
      if (active) setHistoryFailed(true);
    }).finally(() => { if (active) setLoadingChats(false); });
    return () => { active = false; };
  }, [effectiveUserId,reloadHistory]);

  // Fetch messages whenever activeChatId changes
  useEffect(() => {
    setMessageFailed(false);
    if (!activeChatId) {
      setLoadingMessages(false);
      setMessages([]);
      return;
    }
    let isCancelled = false;
    const fetchChatMessages = async () => {
      setLoadingMessages(true);
      try {
        const msgs = await knowledgeChatApi.listMessages(activeChatId, effectiveUserId);
        if (!isCancelled) {
          setMessages(msgs);
        }
      } catch (err) {
        console.error('Failed to load messages for chat:', activeChatId, err);
        if (!isCancelled) {setMessages([]);setMessageFailed(true)}
      } finally {
        if (!isCancelled) setLoadingMessages(false);
      }
    };
    fetchChatMessages();
    return () => {
      isCancelled = true;
    };
  }, [activeChatId, effectiveUserId,reloadMessage]);

  // Create New Chat
  const handleCreateNewChat = async () => {
    try {
      const newChat = await knowledgeChatApi.createChat(effectiveUserId, 'New conversation');
      setChats((prev) => [newChat, ...prev]);
      setActiveView('chat');
      setActiveChatId(newChat.id);
      setMessages([]);
      setTimeout(() => composerInputRef.current?.focus(), 50);
    } catch (err) {
      setUploadError('Could not create a conversation. Try again.');
    }
  };

  // Send Message
  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend !== undefined ? textToSend : inputMessage).trim();
    if (!text || sending || historyFailed || messageFailed) return;

    setSending(true);
    setReplyPreview(null);
    let targetChatId = activeChatId;
    // Auto-create chat if none active
    if (!targetChatId) {
      try {
        const newChat = await knowledgeChatApi.createChat(effectiveUserId, 'New conversation');
        setChats((prev) => [newChat, ...prev]);
        targetChatId = newChat.id;
        setActiveChatId(newChat.id);
      } catch (err) {
        setSending(false);
        setUploadError('Could not start a chat. Check the gateway and retry.');
        return;
      }
    }

    setInputMessage('');
    if(finding) closeFind();

    // Optimistic user message bubble
    const tempUserMsg: ChatMessageDTO = {
      id: `temp-${Date.now()}`,
      chat_id: targetChatId,
      role: 'user',
      content: text,
      created_at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      const assistantMsg = await knowledgeChatApi.sendMessage(targetChatId, {
        content: text,
        userId: effectiveUserId,
        userRole: userRole || profile?.role || 'ENGINEER',
        userName: profile?.name || 'Team Member',
        clearance: clearance || profile?.clearance || 'ALL_TEAM',
      }, delta => setReplyPreview(prev => ({ chatId: targetChatId, text: (prev?.text ?? '') + delta })));

      // A failed refresh must never turn a confirmed send back into a draft.
      if (currentChat.current===targetChatId) {
        setMessages(prev=>[...prev.filter(m=>m.id!==tempUserMsg.id && m.id!==assistantMsg.id),tempUserMsg,assistantMsg]);
      }
      try {
        const [updatedChats,freshMessages] = await Promise.all([
          knowledgeChatApi.listChats(effectiveUserId),
          knowledgeChatApi.listMessages(targetChatId,effectiveUserId)
        ]);
        setChats(updatedChats);
        if (currentChat.current===targetChatId) setMessages(freshMessages);
      } catch {
        if(currentChat.current===targetChatId) setUploadError('Message sent. Reload to refresh conversation history.');
      }
    } catch (err: any) {
      console.error('Failed to send message:', err);
      const failedKey = `tars-draft:${effectiveUserId}:${targetChatId}`;
      setDrafts(prev=>({...prev,[failedKey]:text}));
      sessionStorage.setItem(failedKey,text);
      if (currentChat.current !== targetChatId) return;
      // Append truthful failure notice
      const errorMsg: ChatMessageDTO = {
        id: `err-${Date.now()}`,
        chat_id: targetChatId,
        role: 'assistant',
        content: `Sorry, unable to process request: ${err?.message || 'Network error'}. Please try again.`,
        created_at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setReplyPreview(null);
      setSending(false);
      setTimeout(() => composerInputRef.current?.focus(), 50);
    }
  };

  // Rename Chat
  const handleStartRename = (chat: ChatSessionDTO, e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpenChatId(null);
    setEditingChatId(chat.id);
    setEditingTitle(chat.title);
  };

  const handleSaveRename = async (chatId: string) => {
    if (!editingTitle.trim()) {
      setEditingChatId(null);
      return;
    }
    try {
      const updated = await knowledgeChatApi.renameChat(chatId, editingTitle.trim(), effectiveUserId);
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, title: updated.title } : c)));
    } catch (err) {
      setUploadError('Could not rename this conversation. Please retry.');
    } finally {
      setEditingChatId(null);
    }
  };

  // Delete Chat
  const handleConfirmDeleteChat = async () => {
    if (!chatToDelete) return;
    try {
      await knowledgeChatApi.deleteChat(chatToDelete.id, effectiveUserId);
      const remaining = chats.filter((c) => c.id !== chatToDelete.id);
      setChats(remaining);
      savePins(pinned.filter(id=>id!==chatToDelete.id));
      sessionStorage.removeItem('tars-draft:'+effectiveUserId+':'+chatToDelete.id);
      if (activeChatId === chatToDelete.id) {
        if (remaining.length > 0) {
          setActiveChatId(remaining[0].id);
        } else {
          setActiveChatId(null);
          setMessages([]);
        }
      }
    } catch (err) {
      setUploadError('Could not delete this conversation. Please retry.');
    } finally {
      setDeleteDialogOpen(false);
      setChatToDelete(null);
    }
  };

  // Clear Chat Messages
  const handleConfirmClearChat = async () => {
    const target = chatToClear || (activeChatId ? chats.find((c) => c.id === activeChatId) : null);
    if (!target) return;
    try {
      await knowledgeChatApi.clearChat(target.id, effectiveUserId);
      if (activeChatId === target.id) {
        setMessages([]);
      }
    } catch (err) {
      setUploadError('Could not clear this conversation. Please retry.');
    } finally {
      setClearDialogOpen(false);
      setChatToClear(null);
    }
  };

  // Copy message
  const handleCopyMessage = async (id: string, text: string) => {
    try {await navigator.clipboard.writeText(text)}
    catch {setUploadError('Clipboard unavailable. Select the text and copy it manually.');return}
    setCopiedMessageId(id);
    setTimeout(() => setCopiedMessageId(null), 2000);
  };

  // Open Document Reader from attachment card
  const handleOpenReaderForAttachment = (att: ChatAttachment) => {
    const lakeDoc = lakeDocuments.find(
      (d) =>
        (att.doc_id && (d.id === att.doc_id || d.doc_id === att.doc_id)) ||
        (d.filename || d.title) === att.file_name
    );
    setReaderModal({
      open: true,
      title: att.file_name,
      department: lakeDoc?.department || 'GENERAL',
      clearance: lakeDoc?.clearance || 'ALL_TEAM',
      content:
        lakeDoc?.content ||
        lakeDoc?.raw_text ||
        lakeDoc?.preview || '',
      pageCount: att.pages || lakeDoc?.pages || 1,
      chunkCount: lakeDoc?.chunk_count || 1,
    });
  };

  // Quick prompt to ask about this document
  const handleAskAboutDoc = (fileName: string) => {
    setActiveView('chat');
    setInputMessage(inputMessage.trim()?inputMessage+'\nAbout "'+fileName+'": ':`Summarize the key points and decisions in "${fileName}"`);
    setTimeout(() => composerInputRef.current?.focus(), 50);
  };

  // Retry document upload
  const handleRetryUpload = async (uploadMsgId: string) => {
    const file = fileUploadMapRef.current.get(uploadMsgId);
    if (!file) return;

    setMessages((prev) =>
      prev.map((m) =>
        m.id === uploadMsgId && m.attachment
          ? {
              ...m,
              attachment: {
                ...m.attachment,
                status: 'uploading',
                progress: 0,
                error_message: undefined,
              },
            }
          : m
      )
    );

    try {
      const uploaded = await ingestionApi.uploadDocumentXHR(file, (pct) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === uploadMsgId && m.attachment
              ? { ...m, attachment: { ...m.attachment, progress: pct } }
              : m
          )
        );
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === uploadMsgId && m.attachment
            ? {
                ...m,
                attachment: {
                  ...m.attachment,
                  status: 'indexed',
                  progress: 100,
                  doc_id: uploaded.doc_id,
                  pages: uploaded.pages,
                },
              }
            : m
        )
      );
      fetchLakeDocuments();
    } catch (err: any) {
      const errorMsg = err?.message || 'Upload retry failed.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === uploadMsgId && m.attachment
            ? {
                ...m,
                attachment: {
                  ...m.attachment,
                  status: 'error',
                  error_message: errorMsg,
                },
              }
            : m
        )
      );
    }
  };

  // Document Upload
  const handleFileUploadWithRef = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];

    // Auto-create chat if none active
    let targetChatId = activeChatId;
    if (!targetChatId) {
      try {
        const newChat = await knowledgeChatApi.createChat(effectiveUserId, `Upload: ${file.name}`);
        setChats((prev) => [newChat, ...prev]);
        targetChatId = newChat.id;
        setActiveChatId(newChat.id);
      } catch (err) {
        console.error('Failed to create chat for upload:', err);
        return;
      }
    }

    const uploadMsgId = `upload-${Date.now()}`;
    fileUploadMapRef.current.set(uploadMsgId, file);
    const format = file.name.split('.').pop()?.toUpperCase() || 'DOC';

    // Insert visible upload item in the active chat conversation immediately
    const newAttachmentMsg: ChatMessageDTO = {
      id: uploadMsgId,
      chat_id: targetChatId,
      role: 'user',
      content: `[Uploaded document: ${file.name}]`,
      created_at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachment: {
        file_name: file.name,
        file_size: file.size,
        format,
        status: 'uploading',
        progress: 0,
      },
    };

    setMessages((prev) => [...prev, newAttachmentMsg]);
    setUploading(true);
    setUploadProgress(0);
    setUploadError(null);

    try {
      const uploaded = await ingestionApi.uploadDocumentXHR(file, (pct) => {
        setUploadProgress(pct);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === uploadMsgId && m.attachment
              ? { ...m, attachment: { ...m.attachment, progress: pct } }
              : m
          )
        );
      });

      setUploadProgress(100);
      setUploadSuccess(`Ingested "${uploaded.title}" (${uploaded.pages} pages) into local sovereign memory.`);
      setTimeout(() => {
        setUploadSuccess(null);
        setUploadProgress(0);
      }, 5000);

      // Update attachment card to indexed
      setMessages((prev) =>
        prev.map((m) =>
          m.id === uploadMsgId && m.attachment
            ? {
                ...m,
                attachment: {
                  ...m.attachment,
                  status: 'indexed',
                  progress: 100,
                  doc_id: uploaded.doc_id,
                  pages: uploaded.pages,
                },
              }
            : m
        )
      );

      // Refresh Lake documents
      fetchLakeDocuments();

      // Assistant acknowledgment
      const assistMsgId = `tars-ack-${Date.now()}`;
      const assistMsg: ChatMessageDTO = {
        id: assistMsgId,
        chat_id: targetChatId,
        role: 'assistant',
        content: `I have indexed **${uploaded.title || file.name}** (${uploaded.pages || 1} pages) into company sovereign memory.\n\nYou can ask questions about its contents, clauses, or implications right away.`,
        created_at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        citations: [
          {
            doc_id: uploaded.doc_id || 'DOC-NEW',
            doc_title: uploaded.title || file.name,
            page_number: 1,
            snippet: `Document "${uploaded.title || file.name}" was ingested and indexed into Documents.`,
          },
        ],
      };
      setMessages((prev) => [...prev, assistMsg]);

    } catch (err: any) {
      const errorMsg = err?.message || 'Upload failed. Ensure the file is a supported format.';
      setUploadError(errorMsg);
      console.error(err);

      setMessages((prev) =>
        prev.map((m) =>
          m.id === uploadMsgId && m.attachment
            ? {
                ...m,
                attachment: {
                  ...m.attachment,
                  status: 'error',
                  error_message: errorMsg,
                },
              }
            : m
        )
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Filtered Chats
  const filteredChats = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    const rank=new Map(pinned.map((id,i)=>[id,i]));
    return chats.filter(c=>c.title.toLowerCase().includes(q))
      .sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
  }, [chats,chatSearch,pinned]);

  const activeChat = useMemo(() => {
    return chats.find((c) => c.id === activeChatId) || null;
  }, [chats, activeChatId]);

  const exportChat = () => {
    const title = activeChat?.title || 'Conversation';
    const body = messages.map(message => {
      const sources = (message.citations || []).map(c =>
        `- ${c.doc_title}, page ${c.page_number} · ${c.snippet}`).join('\n');
      return `## ${message.role === 'user' ? 'You' : 'TARS'}\n\n${message.content}` +
        (sources ? `\n\n### Sources\n${sources}` : '');
    }).join('\n\n');
    const url = URL.createObjectURL(new Blob([`# ${title}\n\n${body}\n`], { type:'text/markdown' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = title.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 70) + '.md';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const sampleQueries = [
    {label:'Documents', icon:BookOpen, question: lakeDocuments.length ? `Summarize ${lakeDocuments[0].filename}` : 'What are our company policies?'},
    {label:'Customers', icon:Handshake, question:'What commitments have we made?'},
    {label:'Decisions', icon:Waypoints, question:'Why did we choose our tech stack?'},
    {label:'Planning', icon:ChartNoAxesCombined, question: userRole === 'FOUNDER' ? 'What affects our runway?' : 'What are the team priorities?'},
  ];

  // Documents calculations
  const departmentCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: lakeDocuments.length };
    for (const doc of lakeDocuments) {
      const d = (doc.department || 'GENERAL').toUpperCase();
      counts[d] = (counts[d] || 0) + 1;
    }
    return counts;
  }, [lakeDocuments]);

  const filteredLakeDocuments = useMemo(() => {
    const rows=lakeDocuments.filter((doc) => {
      const docDept = (doc.department || 'GENERAL').toUpperCase();
      const matchesDept = lakeDepartment === 'ALL' || docDept === lakeDepartment;
      const title = (doc.filename || doc.title || '').toLowerCase();
      const format = (doc.format || '').toLowerCase();
      const q = lakeSearch.trim().toLowerCase();
      const matchesSearch = !q || title.includes(q) || docDept.toLowerCase().includes(q) || format.includes(q) || (doc.content||doc.preview||'').toLowerCase().includes(q);
      return matchesDept && matchesSearch;
    });
    if(order==='name')rows.sort((a,b)=>(a.filename||'').localeCompare(b.filename||'',undefined,{numeric:true}));
    if(order==='oldest')rows.reverse();
    return rows;
  }, [lakeDocuments, lakeDepartment, lakeSearch,order]);

  useEffect(() => setCurrentPage(1), [lakeSearch, lakeDepartment, order, pageSize]);
  const totalPages = Math.max(1, Math.ceil(filteredLakeDocuments.length / pageSize));
  useEffect(() => setCurrentPage(p => Math.min(p, totalPages)), [totalPages]);

  const paginatedDocs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredLakeDocuments.slice(start, start + pageSize);
  }, [filteredLakeDocuments, currentPage, pageSize]);

  const historyList = <div className="chat-rail">
    <div><span className="section-label">Conversations</span>
      {(chats.length>=6 || chatSearch) && <input aria-label="Filter conversations" type="search"
        value={chatSearch} onChange={e=>setChatSearch(e.target.value)} placeholder="Filter chats"/>}
    </div>
    <div>
      {loadingChats ? <Skeleton className="h-10 w-full"/> :
        !filteredChats.length ? <p className="p-2 text-xs">{chatSearch?'No matching chats.':'No conversations yet.'}</p> :
        filteredChats.map(c=>{
          const isPinned=pinned.includes(c.id);
          const expanded=menuOpenChatId===c.id;
          return <div key={c.id} className="history-row" onKeyDown={e=>{
            if(e.key==='Escape'&&(expanded||editingChatId===c.id)){
              e.preventDefault();setMenuOpenChatId(null);setEditingChatId(null);
              e.currentTarget.querySelector<HTMLButtonElement>('button')?.focus();
            }
          }}>
            {editingChatId===c.id ?
              <form onSubmit={e=>{e.preventDefault();handleSaveRename(c.id)}}>
                <input autoFocus aria-label="Conversation name" value={editingTitle} onChange={e=>setEditingTitle(e.target.value)}/>
                <button aria-label="Save name"><Check size={15}/></button>
                <button type="button" aria-label="Cancel rename" onClick={()=>setEditingChatId(null)}><CloseFind size={15}/></button>
              </form> : <>
              <button className="history-open" aria-current={activeChatId===c.id} title={c.title}
                onClick={()=>{setActiveChatId(c.id);setHistoryOpen(false);setMenuOpenChatId(null)}}>
                {isPinned?<Pin size={14} aria-label="Pinned" color="var(--spot)"/>:<MessageSquare size={14}/>}
                <span className="truncate">{c.title}</span>
              </button>
              <button className="chat-options" aria-expanded={expanded} title="Chat Options" aria-label={'Options for '+c.title}
                onClick={()=>setMenuOpenChatId(expanded?null:c.id)}><MoreVertical size={15}/></button>
              {expanded && <div className="history-actions">
                <button onClick={()=>{
                  savePins(isPinned?pinned.filter(id=>id!==c.id):[c.id,...pinned]);setMenuOpenChatId(null);
                }}>{isPinned?<PinOff size={14}/>:<Pin size={14}/>}{isPinned?'Unpin':'Pin'} chat</button>
                <button onClick={e=>handleStartRename(c,e)}><Edit2 size={14}/>Rename</button>
                <button onClick={()=>{setMenuOpenChatId(null);setChatToDelete(c);setDeleteDialogOpen(true)}}><Trash2 size={14}/>Delete</button>
              </div>}
            </>}
          </div>
        })}
    </div>
  </div>;
  const blank = !loadingMessages && !messages.length;
  return (
    <div className="h-full flex flex-col flex-1 min-h-0 overflow-hidden space-y-3">
      <div className="knowledge-tools">
            <h1 className="sr-only">Knowledge</h1>
            <SegmentedControl
              size="sm"
              options={[
                { value: 'chat', label: 'Chat' },
                { value: 'lake', label: 'Documents', badge: lakeDocuments.length },
              ]}
              value={activeView}
              onChange={(v) => setActiveView(v as any)}
            />
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.docx,.txt,.csv,.xlsx,.md,.json,.pptx"
              onChange={(e) => handleFileUploadWithRef(e.target.files)}
            />
            <div className="knowledge-actions">
              <button className="history-toggle" onClick={()=>{setActiveView('chat');setHistoryOpen(true)}} aria-label="Conversation history" title="Conversation history"><History size={17}/></button>
              <button onClick={handleCreateNewChat} disabled={historyFailed||loadingChats} title="New chat" aria-label="New chat"><SquarePen size={16}/><span>New chat</span></button>
              <button onClick={()=>fileInputRef.current?.click()} disabled={uploading} aria-label="Upload document" title="Upload document">
                <UploadCloud size={17}/><span>{uploading?'Uploading…':'Upload'}</span>
              </button>
            </div>
      </div>
      {/* Upload Toast (For Documents view or subtle feedback) */}
      {uploadSuccess && (
        <div className="p-2.5 px-3.5 rounded-[12px] border border-[#0071E3]/[0.22] dark:border-[#0A84FF]/[0.22] bg-[#0071E3]/[0.08] dark:bg-[#0A84FF]/[0.10] text-[#0051A2] dark:text-[#0A84FF] text-xs flex items-center gap-2 shrink-0 animate-slide-up">
          <Check className="w-3.5 h-3.5 shrink-0 text-[#0071E3] dark:text-[#0A84FF]" />
          <span className="flex-1 font-medium truncate">{uploadSuccess}</span>
          <button onClick={() => setUploadSuccess(null)} className="text-[10px] font-medium opacity-60 hover:opacity-100 transition-opacity">
            Dismiss
          </button>
        </div>
      )}

      {uploadError && (
        <div className="p-2.5 px-3.5 rounded-[12px] border border-[#FF3B30]/[0.22] bg-[#FF3B30]/[0.08] text-[#C0392B] dark:text-[#FF453A] text-xs flex items-center gap-2 shrink-0 animate-slide-up">
          <span className="flex-1 font-medium truncate">{uploadError}</span>
          <button onClick={() => setUploadError(null)} className="text-[10px] font-medium opacity-60 hover:opacity-100 transition-opacity">
            Dismiss
          </button>
        </div>
      )}

      {/* VIEW 1: PERSISTENT COMPANY KNOWLEDGE CHATBOT */}
      {activeView === 'chat' && (
        <div className="chat-frame">

          {rail && !historyOpen && chats.length>0 && createPortal(historyList,rail)}
          <Dialog isOpen={historyOpen} onClose={()=>setHistoryOpen(false)} title="Conversations">{historyList}</Dialog>
          {(historyFailed || messageFailed) && <div className="load-warning" role="alert">
            {historyFailed?'Could not load your conversation list.':'Could not load this conversation.'}
            <button onClick={()=>historyFailed?retryHistory():retryMessage()}>Retry</button>
          </div>}
          <div className={blank?'conversation blank':'conversation'}>
            {!blank && <div className="chat-header">
              <span className="truncate">{activeChat?.title || 'Conversation'}</span>
              <div className="flex items-center gap-1.5">
                {messages.length>0 && <button ref={findButton} className="p-2" aria-label="Find in conversation" title="Find in conversation" aria-expanded={finding} onClick={()=>finding?closeFind():setFinding(true)}><Search size={16}/></button>}
                {messages.length > 0 && <button className="p-2 rounded-lg hover:bg-tars-surface-secondary" title="Export conversation" aria-label="Export conversation" onClick={exportChat}><Download size={15}/></button>}
                {messages.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<RotateCcw className="w-3.5 h-3.5" />}
                    onClick={() => setClearDialogOpen(true)}
                    className="text-xs text-[#6E6E73] dark:text-[#8E8E93]"
                  >
                    Clear Chat
                  </Button>
                )}

                {activeChat && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Trash className="w-3.5 h-3.5 text-[#FF3B30]" />}
                    onClick={() => {
                      setChatToDelete(activeChat);
                      setDeleteDialogOpen(true);
                    }}
                    className="text-xs text-[#FF3B30] hover:bg-[#FF3B30]/[0.08]"
                  >
                    Delete
                  </Button>
                )}
              </div>
            </div>}

            {finding && !blank && <div className="find-bar" role="search">
              <Search size={16} aria-hidden="true" />
              <input autoFocus placeholder="Find in chat" aria-label="Search messages" value={phrase}
                onChange={e=>{setPhrase(e.target.value);setCursor(0)}} onKeyDown={e=>{
                  if(e.key==='Escape')closeFind();
                  if(e.key==='Enter'){e.preventDefault();moveMatch(e.shiftKey?-1:1);}
                }}/>
              <span role="status">{phrase.trim()?(results.length?(cursor+1)+' / '+results.length:'No matches'):''}</span>
              <button aria-label="Previous match" disabled={!results.length} onClick={()=>moveMatch(-1)}><ChevronLeft size={16}/></button>
              <button aria-label="Next match" disabled={!results.length} onClick={()=>moveMatch(1)}><ChevronRight size={16}/></button>
              <button aria-label="Close search" onClick={closeFind}><CloseFind size={16}/></button>
            </div>}
            <div className="message-scroll">
              {loadingMessages ? (
                <div className="space-y-4 py-8 max-w-2xl mx-auto">
                  <div className="flex items-center gap-2 text-xs text-[#8E8E93]">
                    <Spinner size="sm" />
                    <span>Loading conversation history...</span>
                  </div>
                  <Skeleton className="h-14 w-3/4 rounded-[16px]" />
                  <Skeleton className="h-20 w-5/6 rounded-[16px]" />
                </div>
              ) : messages.length === 0 ? (
                <div className="ask-start">
                  <h2>Ask your workspace</h2>
                </div>
              ) : (
                <div className="space-y-6 max-w-3xl mx-auto">
                  {messages.map((m) => {
                    const isUser = m.role === 'user';
                    const hasCitations = m.citations && m.citations.length > 0;

                    return (
                      <div
                        key={m.id} ref={currentMatch===m.id?matchRef:null} data-match={currentMatch===m.id}
                        className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-2`}
                      >
                        {/* If message has an attachment, render dedicated Sovereign Attachment Card */}
                        {m.attachment ? (
                          <div className="w-full max-w-[92%] sm:max-w-[85%] rounded-[16px] border border-black/[0.1] dark:border-white/[0.12] bg-white dark:bg-[#252528] p-3.5 shadow-sm space-y-2.5 transition-all">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <div className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
                                  m.attachment.format === 'PDF'
                                    ? 'bg-[#FF3B30]/10 text-[#FF3B30]'
                                    : m.attachment.format === 'CSV' || m.attachment.format === 'XLSX'
                                    ? 'bg-[#34C759]/10 text-[#34C759]'
                                    : 'bg-[#0071E3]/10 text-[#0071E3] dark:text-[#0A84FF]'
                                }`}>
                                  <FileText className="w-5 h-5" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-black dark:text-white truncate" title={m.attachment.file_name}>
                                    {m.attachment.file_name}
                                  </div>
                                  <div className="text-[11px] text-[#6E6E73] dark:text-[#8E8E93] flex items-center gap-1.5 mt-0.5">
                                    {m.attachment.file_size ? (
                                      <span>{(m.attachment.file_size / 1024).toFixed(0)} KB</span>
                                    ) : null}
                                    {m.attachment.pages ? (
                                      <>
                                        <span>•</span>
                                        <span>{m.attachment.pages} pages</span>
                                      </>
                                    ) : null}
                                    <span>•</span>
                                    <span className="font-mono text-[10px] uppercase text-[#0071E3] dark:text-[#0A84FF]">{m.attachment.format || 'DOC'}</span>
                                  </div>
                                </div>
                              </div>

                              {/* Status Badge */}
                              <div className="shrink-0">
                                {m.attachment.status === 'uploading' && (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#0071E3]/10 text-[#0071E3] dark:text-[#0A84FF]">
                                    <Spinner size="sm" />
                                    <span>Uploading {m.attachment.progress || 0}%</span>
                                  </span>
                                )}
                                {m.attachment.status === 'indexed' && (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#34C759]/10 text-[#248A3D] dark:text-[#30D158]">
                                    <Check className="w-3 h-3" />
                                    <span>Indexed and ready</span>
                                  </span>
                                )}
                                {m.attachment.status === 'error' && (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#FF3B30]/10 text-[#FF3B30]">
                                    <AlertTriangle className="w-3 h-3" />
                                    <span>Upload failed</span>
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Uploading Progress Bar */}
                            {m.attachment.status === 'uploading' && (
                              <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#0071E3] dark:bg-[#0A84FF] transition-all duration-150 ease-out"
                                  style={{ width: `${Math.max(8, m.attachment.progress || 0)}%` }}
                                />
                              </div>
                            )}

                            {/* Indexed Quick Actions */}
                            {m.attachment.status === 'indexed' && (
                              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-black/[0.05] dark:border-white/[0.06]">
                                <button
                                  type="button"
                                  onClick={() => handleAskAboutDoc(m.attachment!.file_name)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11px] font-medium bg-[#0071E3]/[0.08] dark:bg-[#0A84FF]/[0.12] text-[#0071E3] dark:text-[#0A84FF] hover:bg-[#0071E3]/[0.15] transition-colors"
                                >
                                  <Sparkles className="w-3 h-3" />
                                  <span>Ask TARS about this document</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenReaderForAttachment(m.attachment!)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11px] font-medium bg-black/[0.04] dark:bg-white/[0.06] text-[#3C3C43] dark:text-[#EBEBF5] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] transition-colors"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>View in Document Reader</span>
                                </button>
                              </div>
                            )}

                            {/* Error Actions */}
                            {m.attachment.status === 'error' && (
                              <div className="flex items-center justify-between pt-1 border-t border-black/[0.05] dark:border-white/[0.06] text-xs">
                                <span className="text-[11px] text-[#FF3B30] truncate mr-2">
                                  {m.attachment.error_message || 'Ingestion failed.'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRetryUpload(m.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-medium bg-[#FF3B30]/10 text-[#FF3B30] hover:bg-[#FF3B30]/20 transition-colors shrink-0"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Retry</span>
                                </button>
                              </div>
                            )}

                            <div className="text-[10px] text-right font-mono text-[#8E8E93]">
                              {m.created_at || 'Just now'}
                            </div>
                          </div>
                        ) : (
                          /* Bubble */
                          <div
                            className={`relative max-w-[88%] sm:max-w-[80%] rounded-[18px] p-4 text-[14px] leading-relaxed shadow-xs transition-all ${
                              isUser
                                ? 'user-balloon text-white rounded-br-[4px]'
                                : 'answer-page'
                            }`}
                          >
                            {!isUser && (
                              <div className="flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.06] pb-2 mb-3 text-xs">
                                <span className="font-semibold text-black dark:text-white flex items-center gap-1.5">
                                  <Mark/> TARS
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyMessage(m.id, m.content)}
                                    className="text-[11px] text-[#6E6E73] dark:text-[#8E8E93] hover:text-black dark:hover:text-white transition-colors flex items-center gap-1"
                                    title="Copy response"
                                  >
                                    {copiedMessageId === m.id ? (
                                      <>
                                        <Check className="w-3 h-3 text-[#0071E3] dark:text-[#0A84FF]" />
                                        <span className="text-[#0071E3] dark:text-[#0A84FF]">Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        <span>Copy</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            )}

                            {isUser ? (
                              <div className="whitespace-pre-wrap">{m.content}</div>
                            ) : (
                              <FormattedAnswer content={m.content} />
                            )}

                            <div
                              className={`text-[10px] mt-2 font-mono ${
                                isUser ? 'text-[var(--subtle)] text-right' : 'text-[#8E8E93] text-left'
                              }`}
                            >
                              {m.created_at || 'Just now'}
                            </div>
                          </div>
                        )}

                        {/* Citation Cards (Under Assistant Reply) */}
                        {!isUser && hasCitations && (
                          <div className="answer-sources">
                            <p>Sources ({m.citations!.length})</p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {m.citations!.map((c, cIdx) => (
                                <button key={cIdx} className="citation-slip" onClick={()=>onOpenCitation(c)}>
                                  <span><strong>{c.doc_title}</strong><small>p. {c.page_number}</small></span>
                                  <span className="line-clamp-2">{c.snippet}</span>
                                  <span>Read excerpt <ArrowRight size={14} aria-hidden="true" /></span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Active Assistant Thinking / Generating Indicator */}
                  {replyPreview?.chatId === activeChatId && replyPreview.text.trim() ? (
                    <div className="flex items-start gap-2.5">
                      <div className="max-w-[85%] rounded-[18px] rounded-tl-[4px] p-4 bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.07] dark:border-white/[0.08]" aria-busy="true">
                        <FormattedAnswer content={replyPreview.text} />
                      </div>
                    </div>
                  ) : sending && (
                    <div className="flex items-start gap-2.5 animate-pulse">
                      <div className="max-w-[75%] rounded-[18px] rounded-tl-[4px] p-4 bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.07] dark:border-white/[0.08] space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-black dark:text-white">
                          <Mark busy/>
                          <span role="status">Searching your workspace…</span>
                        </div>
                        <Skeleton className="h-3 w-48" />
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            <div className="writing">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                className="composer-form"
              >
                <div className="ask-composer">
                  <textarea
                    ref={composerInputRef}
                    rows={1}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    placeholder="Ask TARS about a document, call or decision…"
                    aria-label="Ask TARS" className="min-w-0 w-full py-3.5 pr-14 bg-transparent text-[14px] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none"
                    disabled={sending || loadingChats || historyFailed || messageFailed}
                  />

                  <div className="compose-actions">
                    <button type="button" title="Attach or upload document" onClick={()=>fileInputRef.current?.click()}><Paperclip size={17}/></button>
                    <span>{engine}</span>
                    <button className="submit-query" type="submit" disabled={!inputMessage.trim()||sending||loadingChats||historyFailed||messageFailed} title="Send message (Enter)">
                      {sending?<Spinner size="sm"/>:<ArrowUp size={19}/>}
                    </button>
                  </div>
                </div>
              </form>
              {blank && <div className="prompts">
                <div className="section-label">Suggested questions</div>
                {sampleQueries.slice(0,3).map(({label,icon:Icon,question})=>(
                  <button key={label} disabled={sending||loadingChats||historyFailed||messageFailed} onClick={()=>handleSendMessage(question)}>
                    <Icon size={16}/><span>{question}</span><ArrowUpRight size={15}/>
                  </button>
                ))}
              </div>}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: DOCUMENT LAKE BROWSER */}
      {activeView === 'lake' && (
        <section className="library" aria-label="Document library">
          <div className="library-heading">
            <h2>Document library</h2>
            <span role="status">{filteredLakeDocuments.length} of {lakeDocuments.length} files</span>
          </div>
          <div className="library-filters">
            <label><Search size={17}/><input type="search" aria-label="Search documents" placeholder="Search titles and text" value={lakeSearch} onChange={e=>setLakeSearch(e.target.value)}/></label>
            <select aria-label="Department" value={lakeDepartment} onChange={e=>setLakeDepartment(e.target.value)}>
              {Object.keys(departmentCounts).map(d=><option key={d} value={d}>{d==='ALL'?'All departments':d[0]+d.slice(1).toLowerCase()}</option>)}
            </select>
            <select aria-label="Sort documents" value={order} onChange={e=>setOrder(e.target.value)}>
              <option value="recent">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option>
            </select>
          </div>
          {catalogState==='failed' && <div role="alert" className="load-warning">Could not refresh your documents. <button onClick={fetchLakeDocuments}>Retry</button></div>}
          {catalogState==='loading'?<Skeleton className="h-20 w-full"/>:
            catalogState==='ready' && filteredLakeDocuments.length===0 ?
              <EmptyState icon={<BookOpen size={24}/>} title={lakeDocuments.length?'No matching documents':'Add your first document'}
                description={lakeDocuments.length?'Try a different word or department.':'Upload a file to read it here and ask questions in chat.'}
                actionLabel={lakeDocuments.length?'Clear filters':'Upload a file'}
                onAction={()=>{if(!lakeDocuments.length)fileInputRef.current?.click();setLakeSearch('');setLakeDepartment('ALL')}}/>:
            <div className="library-list">
              {paginatedDocs.map((doc,i)=>{
                const title=doc.filename||doc.title||'Untitled';
                const text=doc.content||doc.preview||'';
                const match=lakeSearch.trim()?text.toLowerCase().indexOf(lakeSearch.trim().toLowerCase()):-1;
                const start=Math.max(0,match-35);
                const format=(doc.format||title.split('.').pop()||'File').toUpperCase();
                const department=doc.department||'General';
                return <button className="file-entry" key={doc.doc_id||i} onClick={()=>setReaderModal({
                  open:true,title,department,content:text,clearance:doc.clearance||'ALL_TEAM',chunkCount:doc.chunk_count,pageCount:doc.page_count})}>
                  <span className="file-stamp" data-format={format} aria-hidden="true">{format.slice(0,5)}</span>
                  <span className="file-name"><strong>{title}</strong>
                    <span>{start>0?'…':''}{text.slice(start,start+155).replace(/[#*|]/g,'').trim()||'Open document'}</span>
                  </span>
                  <span className="file-meta">{department.toLowerCase()}<small>{(doc.clearance||'All team').replace(/_/g,' ').toLowerCase()}</small></span>
                  <ArrowUpRight size={17}/>
                </button>
              })}
            </div>}
          {filteredLakeDocuments.length>10 && <div className="library-pages">
            <select value={pageSize} aria-label="Files per page" onChange={e=>setPageSize(Number(e.target.value))}>{[10,25,50].map(n=><option key={n} value={n}>{n} per page</option>)}</select>
            <button aria-label="Previous page" disabled={currentPage<=1} onClick={()=>setCurrentPage(p=>p-1)}><ChevronLeft size={17}/></button>
            {currentPage} / {totalPages}
            <button aria-label="Next page" disabled={currentPage>=totalPages} onClick={()=>setCurrentPage(p=>p+1)}><ChevronRight size={17}/></button>
          </div>}
        </section>
      )}

      {/* CONFIRMATION DIALOG: DELETE CHAT */}
      <Dialog
        isOpen={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title="Delete Conversation"
        description={`Are you sure you want to delete "${chatToDelete?.title || 'this conversation'}"? This action cannot be undone.`}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirmDeleteChat}
              className="bg-[#FF3B30] hover:bg-[#D70015] text-white border-transparent"
            >
              Delete
            </Button>
          </div>
        }
      />

      {/* CONFIRMATION DIALOG: CLEAR CHAT MESSAGES */}
      <Dialog
        isOpen={clearDialogOpen}
        onClose={() => setClearDialogOpen(false)}
        title="Clear Conversation"
        description="Are you sure you want to clear all messages from this conversation? The conversation itself will be kept."
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setClearDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirmClearChat}
              className="bg-[#FF3B30] hover:bg-[#D70015] text-white border-transparent"
            >
              Clear Messages
            </Button>
          </div>
        }
      />

      {/* Document Reader Modal */}
      <DocumentReaderModal
        isOpen={readerModal.open}
        onClose={() => setReaderModal((prev) => ({ ...prev, open: false }))}
        onAsk={()=>{setReaderModal(prev=>({...prev,open:false}));handleAskAboutDoc(readerModal.title)}}
        initialQuery={readerModal.evidenceQuery ?? (activeView==='lake'?lakeSearch.trim():'')}
        preferText={Boolean(readerModal.evidenceQuery)}
        docTitle={readerModal.title}
        department={readerModal.department}
        clearance={readerModal.clearance}
        content={readerModal.content}
        pageCount={readerModal.pageCount}
        chunkCount={readerModal.chunkCount}
      />
    </div>
  );
};
