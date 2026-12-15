import {useState, useEffect, useRef} from 'react';
import {Dialog} from '../primitives/Dialog';
import {Button} from '../primitives/Button';
import {api} from '../../services/client';
import type {SearchCitation,UserRole} from '../../types/contracts';
import {Volume2, Square, ArrowRight} from 'lucide-react';

type Guide = {name:string; intro:string; days:[string,string,string,string][]};
export const guides:Record<UserRole,Guide>={
  FOUNDER:{name:'Founder',intro:'Give the team a record of what matters now and why.',days:[
    ['Company priorities','Review the company profile','Choose one goal for this quarter','Add a brief explaining how you will measure it'],
    ['Operating decisions','Find a decision that affects the goal','Review its trade-offs with the team','Record the chosen approach in Decisions'],
    ['Customer promises','Review a recent customer conversation','Identify a promise with a deadline','Check that the owner has a task'],
    ['Team handoff','Share a decision in Discussions','Invite questions about the plan','Record the next review date']]},
  ENGINEER:{name:'Engineering',intro:'Trace a change from its original request to a reviewed patch.',days:[
    ['Set up locally','Read the project setup guide','Check the repository conventions','Run the test suite before changing code'],
    ['Read the rules','Open Architecture and inspect an example','Compare the example with a rule in your repository','Review the suggested change with a teammate'],
    ['Trace a requirement','Find a customer request in Calls','Locate its related decision','Write an acceptance test for the agreed behavior'],
    ['First pull request','Make one small change','Run the checks and inspect the diff','Ask for review with a link to the original request']]},
  PRODUCT:{name:'Product',intro:'Follow a customer need from the original conversation to a release.',days:[
    ['Understand the customer','Read a customer transcript','Identify the problem in the customer’s words','Check the context around the quote'],
    ['Define the scope','Compare similar requests','Describe one success measure','Record a trade-off in Decisions'],
    ['Plan delivery','Identify the commitments affected','Discuss timing with engineering','Assign the next task'],
    ['Prepare a release','Draft a release note','Add the draft to Knowledge','Share the review date with the team']]},
  SALES:{name:'Sales',intro:'Check what the team can deliver before making a commitment.',days:[
    ['Review the offer','Read the current product brief','Look up pricing decisions','List open questions for the team'],
    ['Study a call','Read a customer transcript','Identify the key request','Verify what was promised'],
    ['Confirm the scope','Find the relevant product decision','Check delivery dates with the owner','Create a follow-up task'],
    ['Prepare the handoff','Summarize the customer need','Share the source in Discussions','Agree on the next customer update']]},
  NEW_HIRE:{name:'New hire',intro:'Find the people, documents and decisions behind your first assignment.',days:[
    ['Meet the team','Read the company profile','Introduce yourself in Discussions','Ask who can review your first task'],
    ['Find a source','Open the document library','Search for a team policy','Check the cited passage against the document'],
    ['Understand a decision','Find a recent decision','Read the trade-offs','Ask a question about the outcome'],
    ['Take ownership','Choose a task with your manager','Share a progress update','Request feedback on the result']]}
};

// Keep speech on this device. Never fall back to a network voice.
export function ReadAloud({text}:{text:string}) {
  const [voice,setVoice]=useState<SpeechSynthesisVoice>();
  const [playing,setPlaying]=useState(false);
  const [failed,setFailed]=useState(false);
  const active=useRef<SpeechSynthesisUtterance|null>(null);
  useEffect(()=>{
    if(!('speechSynthesis' in window))return;
    const local=()=>setVoice(speechSynthesis.getVoices().find(v=>v.localService && /^en/i.test(v.lang)));
    local();
    speechSynthesis.addEventListener('voiceschanged',local);
    return ()=>speechSynthesis.removeEventListener('voiceschanged',local);
  },[]);
  useEffect(()=>{
    setPlaying(false);setFailed(false);
    return ()=>{if(active.current){active.current=null;speechSynthesis.cancel()}};
  },[text]);
  if(!voice)return null;
  return <Button variant="secondary" icon={playing?<Square size={15}/>:<Volume2 size={15}/>} onClick={()=>{
    if(active.current){active.current=null;speechSynthesis.cancel();setPlaying(false);return}
    const line=new SpeechSynthesisUtterance(text);
    line.voice=voice;line.lang=voice.lang;
    active.current=line;
    line.onend=line.onerror=(e:SpeechSynthesisEvent)=>{
      if(active.current!==line)return;
      active.current=null;setPlaying(false);setFailed(e.type==='error');
    };
    setFailed(false);setPlaying(true);speechSynthesis.speak(line);
  }}>{playing?'Stop reading':failed?'Retry read aloud':'Read aloud'}</Button>
}

interface Props {
  isOpen:boolean;
  onClose:()=>void;
  initialRole:UserRole;
  onOpenCitation:(source:SearchCitation)=>void;
}
export function RoleOnboardingModal({isOpen,onClose,initialRole,onOpenCitation}:Props) {
  const [role,setRole]=useState(initialRole);
  const guide=guides[role];
  const [query,setQuery]=useState('');
  const [reply,setReply]=useState<{text:string;source?:SearchCitation}>();
  const [busy,setBusy]=useState(false);
  return <Dialog isOpen={isOpen} onClose={onClose} title="Role guide" width="max-w-3xl"
    description="Preview the first four days for each role. Track your own tasks in Onboarding.">
    <div className="track-nav">
      {(Object.keys(guides) as UserRole[]).map(r=><button key={r} aria-pressed={r===role} onClick={()=>setRole(r)}>{guides[r].name}</button>)}
    </div>
    <section className="track-guide">
      <h2>{guide.intro}</h2>
      <ReadAloud text={guide.intro+' '+guide.days.map(d=>d.join('. ')).join('. ')}/>
      {guide.days.map(([title,...tasks],i)=><details key={role+i} open={i===0}>
        <summary><span>Day 0{i+1}</span>{title}</summary>
        <ul>{tasks.map(t=><li key={t}>{t}</li>)}</ul>
      </details>)}
    </section>
    <form className="guide-query" onSubmit={async e=>{
      e.preventDefault();if(!query.trim()||busy)return;
      setBusy(true);setReply(undefined);
      try{
        const res=await api.search({query:query.trim(),user_role:initialRole,clearance:initialRole==='FOUNDER'?'EXECUTIVE_ONLY':'ALL_TEAM'});
        const source=res.citations?.[0];
        setReply({text:res.answer?.trim()||source?.snippet||'No matching sources. Try a different question.',source});
      }catch{setReply({text:'Search is unavailable. Check the gateway and try again.'})}
      finally{setBusy(false)}
    }}>
      <input aria-label="Question about your workspace" placeholder="Ask about your workspace" value={query} onChange={e=>setQuery(e.target.value)}/>
      <Button type="submit" loading={busy} disabled={!query.trim()} icon={<ArrowRight size={15}/>}>Ask</Button>
    </form>
    {reply&&<div role="status" className="guide-reply">{reply.text}
      {reply.source&&<button onClick={()=>{onClose();onOpenCitation(reply.source!)}}>{reply.source.doc_title}</button>}
    </div>}
  </Dialog>
}
