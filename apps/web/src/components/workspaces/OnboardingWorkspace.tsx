import {guides,ReadAloud} from '../layout/RoleOnboardingModal';
import type {SearchCitation} from '../../types/contracts';
import React, { useState, useEffect } from 'react';
import { PageHeader } from '../layout/PageHeader';
import { Button } from '../primitives/Button';
import { Drawer } from '../primitives/Drawer';
import { Mark } from '../primitives/Mark';
import { UserRole, CompanyProfile } from '../../types/contracts';
import { api } from '../../services/client';
import { useSessionStore } from '../../state/useSessionStore';
import {
  CheckCircle2,
  Circle,
  HelpCircle,
  Play,
  Square,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  Send,
  Sparkles,
  Clock,
  Compass,
} from 'lucide-react';

interface OnboardingWorkspaceProps {
  userRole: UserRole;
  companyProfile?: CompanyProfile | null;
  onOpenGenesis?: () => void;
  onOpenCitation: (source: SearchCitation) => void;
}

export const OnboardingWorkspace: React.FC<OnboardingWorkspaceProps> = ({
  userRole,
  companyProfile: propProfile,
  onOpenGenesis,
  onOpenCitation,
}) => {
  const { profile: sessionProfile } = useSessionStore();
  const [profile, setProfile] = useState<CompanyProfile | null>(propProfile || null);
  const [activeDay, setActiveDay] = useState(1);
  const progressKey = JSON.stringify(['tars-onboarding-roles-v2', sessionProfile.company_id, sessionProfile.id || sessionProfile.name, userRole]);
  const [completedTasks, setCompletedTasks] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(progressKey) || '{}') || {}; }
    catch { return {}; }
  });
  useEffect(() => { localStorage.setItem(progressKey, JSON.stringify(completedTasks)); }, [progressKey, completedTasks]);


  useEffect(() => {
    if (propProfile) {
      if (sessionProfile?.company_name && propProfile.company_name && propProfile.company_name.toLowerCase().trim() !== sessionProfile.company_name.toLowerCase().trim()) {
        setProfile(null);
      } else {
        setProfile(propProfile);
      }
    } else {
      const userCompany = sessionProfile?.company_name || sessionProfile?.company_id || undefined;
      if (!userCompany) {
        setProfile(null);
      } else {
        api.getCompanyProfile(userCompany).then((p) => {
          if (p && (!sessionProfile?.company_name || p.company_name.toLowerCase().trim() === sessionProfile.company_name.toLowerCase().trim())) {
            setProfile(p);
          } else {
            setProfile(null);
          }
        }).catch(() => {
          setProfile(null);
        });
      }
    }
  }, [propProfile, sessionProfile?.company_name, sessionProfile?.company_id]);

  const companyName = profile?.company_name || sessionProfile.company_name || 'your team';
  const guide=guides[userRole];
  const rawModules=guide.days.map(([title,...tasks],index)=>({day:index+1,title,tasks,description:guide.intro}));

  const modules = rawModules.map((mod) => {
    const isAllTasksDone = mod.tasks.length > 0 && mod.tasks.every((_, idx) => !!completedTasks[`${mod.day}-${idx}`]);
    let status: 'COMPLETED' | 'CURRENT' | 'UPCOMING';
    if (isAllTasksDone) {
      status = 'COMPLETED';
    } else if (mod.day === activeDay) {
      status = 'CURRENT';

    } else {
      status = 'UPCOMING';
    }
    return {
      ...mod,
      status,
    };
  });

  const data = {
    role: userRole,
    title: companyName,
    total_days: modules.length,
    current_day: activeDay,
    modules,
  };

  const [mentorDrawerOpen, setMentorDrawerOpen] = useState(false);
  const [mentorQuery, setMentorQuery] = useState('');
  const [mentorMessages, setMentorMessages] = useState<
    { sender: 'user' | 'mentor'; text: string; citation?: SearchCitation }[]
  >([
    {
      sender: 'mentor',
      text: 'Ask about your checklist or search the documents your team has added.',
    },
  ]);
  const [mentorLoading, setMentorLoading] = useState(false);

  const toggleTask = (day: number, index: number) => {
    const key = `${day}-${index}`;
    setCompletedTasks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const currentModule = data.modules.find((m) => m.day === activeDay) || data.modules[0];

  const handleAskMentor = async (questionText: string) => {
    if (!questionText.trim() || mentorLoading) return;
    const userMsg = questionText.trim();
    setMentorMessages((prev) => [...prev, { sender: 'user', text: userMsg }]);
    setMentorQuery('');
    setMentorLoading(true);

    const lower = userMsg.toLowerCase();
    // 1. Role-specific context answers
    if (
      lower.includes('my role') ||
      lower.includes('my primary role') ||
      lower.includes('what is my role') ||
      lower.includes('whats my role') ||
      lower.includes('who am i') ||
      lower.includes('my responsibilities')
    ) {
      setMentorMessages(prev=>[...prev,{sender:'mentor',text:guide.name+' · '+guide.intro+' Today’s focus is '+currentModule.title+'.'}]);
      setMentorLoading(false);
      return;
    }

    // 2. Query Real Backend Search (Track 4 Socratic Mentor Integration)
    try {
      const searchRes = await api.search({
        query: userMsg,
        department: 'ALL',
        clearance: userRole === 'FOUNDER' ? 'EXECUTIVE_ONLY' : 'ALL_TEAM',
        user_role: userRole,
      });

      const source=searchRes.citations?.[0];
      setMentorMessages(prev=>[...prev,{sender:'mentor',text:searchRes.answer?.trim()||source?.snippet||'No matching sources. Try a different question.',citation:source}]);
    } catch {
      setMentorMessages(prev => [...prev, {sender:'mentor', text:'Search is unavailable. Check the gateway and try again.'}]);
    } finally {
      setMentorLoading(false);
    }
  };


  const totalTasks = data.modules.reduce((acc, m) => acc + m.tasks.length, 0);
  const completedCount = data.modules.reduce((n,mod)=>n+mod.tasks.filter((_,i)=>completedTasks[`${mod.day}-${i}`]).length,0);
  const progressPct = totalTasks ? Math.round((completedCount / totalTasks) * 100) : 0;

  const suggestedQueries = [
    `What are the founding principles of ${companyName}?`,
    `What are my responsibilities?`,
    `What tools do we use at ${companyName}?`,
  ];

  if (!profile || !profile.company_name) {
    return (
      <div className="space-y-6">
        <PageHeader

          title={`Onboarding`}
          description="Follow your checklist and ask questions as you get started."
        />
        <section className="plan-start">
          <div>
            <h2>Build your onboarding plan</h2>
            <p>Add your company details and tools to create a checklist for each role.</p>
            {onOpenGenesis && <Button variant="primary" onClick={onOpenGenesis}>Start setup <span aria-hidden="true">→</span></Button>}
          </div>
          <ol>
            {['Describe your team and product','Set the policies your team follows','Add a document for new starters'].map((line,i) =>
              <li key={line}><span>0{i+1}</span>{line}</li>)}
          </ol>
          <Mark/>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader

        title={`Onboarding`}
        description="Follow your checklist and ask questions as you get started."
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={<Sparkles className="w-4 h-4" />}
            onClick={() => setMentorDrawerOpen(true)}
          >
            Ask Mentor
          </Button>
        }
      />

      <section className="plan-route" aria-label="Your onboarding progress">
        <header>
          <div><span className="plate-caption">{guide.name} · Day {activeDay}</span>
          <h2>{currentModule.title}</h2></div>
          <div><strong>{progressPct}%</strong><span>{completedCount} of {totalTasks} done</span></div>
        </header>
        <div className="route-days">
          {data.modules.map(mod=>{
            const done=mod.tasks.filter((_,idx)=>completedTasks[`${mod.day}-${idx}`]).length;
            return <button key={mod.day} aria-pressed={activeDay===mod.day} onClick={()=>setActiveDay(mod.day)}>
              <div aria-hidden="true">{mod.tasks.map((_,i)=><i key={i} data-done={!!completedTasks[`${mod.day}-${i}`]}/>)}</div>
              <span>Day {mod.day}<small>{done}/{mod.tasks.length}</small></span>
              {mod.title}
            </button>
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 day-checklist">
          <div className="rounded-[20px] border border-black/[0.08] dark:border-white/[0.10] bg-white dark:bg-[#1C1C1E] p-5 sm:p-6 space-y-5 shadow-sm">
            <div>
              <h3 className="plate-caption">Day {activeDay} · {currentModule.status==='COMPLETED'?'Complete':'Checklist'}</h3>
              <p className="text-[13px] text-[#6E6E73] dark:text-[#8E8E93] mt-1.5 leading-relaxed">
                {currentModule.description}
              </p>
            </div>

            <div className="space-y-2.5 pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
              <ReadAloud text={currentModule.title+'. '+currentModule.tasks.join('. ')}/>
              <div className="space-y-2">
                {currentModule.tasks.map((task, idx) => {
                  const isChecked = !!completedTasks[`${currentModule.day}-${idx}`];
                  return (
                    <label
                      key={idx}
                      className={`flex items-start gap-3 p-3.5 rounded-[14px] border transition-all duration-200 cursor-pointer select-none group ${
                        isChecked
                          ? 'bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 border-black/[0.06] dark:border-white/[0.06] opacity-70'
                          : 'bg-white dark:bg-[#1C1C1E] border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.14] dark:hover:border-white/[0.14] hover:shadow-sm'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {isChecked ? (
                          <CheckCircle2 className="w-4 h-4 text-[#0A84FF]" />
                        ) : (
                          <div className="w-4 h-4 rounded-full border-2 border-black/[0.20] dark:border-white/[0.20] group-hover:border-black/[0.40] dark:group-hover:border-white/[0.40] transition-colors" />
                        )}
                      </div>
                      <input type="checkbox" checked={isChecked} onChange={() => toggleTask(currentModule.day, idx)} className="sr-only" />
                      <span className={`text-[13px] leading-snug ${isChecked ? 'line-through text-[#8E8E93]' : 'text-black dark:text-white'}`}>
                        {task}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
              <Button variant="secondary" size="sm" disabled={activeDay <= 1} icon={<ArrowLeft className="w-3.5 h-3.5" />} onClick={() => setActiveDay((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <Button variant="primary" size="sm" disabled={activeDay >= data.modules.length} icon={<ArrowRight className="w-3.5 h-3.5" />} iconPosition="right" onClick={() => setActiveDay((p) => Math.min(data.modules.length, p + 1))}>
                Next Day
              </Button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 mentor-links">
          <div>
            <h3 className="plate-caption">Ask the mentor</h3>
            <div>
              {suggestedQueries.map((q, i) => (
                <button
                  key={i}
                  onClick={() => { setMentorDrawerOpen(true); handleAskMentor(q); }}
                  className="w-full text-left p-3 rounded-[12px] border border-black/[0.07] dark:border-white/[0.08] bg-[#F5F5F7]/70 dark:bg-[#2C2C2E]/40 hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E]/70 text-[12px] text-black dark:text-white transition-all duration-150 leading-snug group"
                >
                  <span className="flex items-start gap-2">
                    <ArrowRight className="w-3 h-3 mt-0.5 text-[#0071E3] dark:text-[#0A84FF] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                    <span>{q}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Socratic Mentor Drawer */}
      <Drawer
        isOpen={mentorDrawerOpen}
        onClose={() => setMentorDrawerOpen(false)}
        title="Onboarding mentor"
        subtitle="Ask about a task, a policy or a document."
        width="max-w-md sm:max-w-lg"
        footer={
          <form
            onSubmit={(e) => { e.preventDefault(); handleAskMentor(mentorQuery); }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={mentorQuery}
              onChange={(e) => setMentorQuery(e.target.value)}
              aria-label="Ask the mentor" placeholder="Ask about your workspace"
              className="flex-1 min-w-0 px-3.5 py-2.5 text-[13px] rounded-full border border-black/[0.10] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 focus:border-[#0071E3] transition-all"
            />
            <Button type="submit" variant="primary" size="sm" loading={mentorLoading} icon={<Send className="w-3.5 h-3.5" />}>
              Ask
            </Button>
          </form>
        }
      >
        <div className="space-y-3">
          {mentorMessages.map((m, idx) => (
            <div
              key={idx}
              className={`px-4 py-3.5 rounded-[16px] text-[13px] leading-relaxed ${
                m.sender === 'user'
                  ? 'bg-[#0071E3] text-white ml-8'
                  : 'bg-[#F5F5F7] dark:bg-[#2C2C2E] text-black dark:text-white mr-4'
              }`}
            >
              <div className={`text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${m.sender === 'user' ? 'text-white/60' : 'text-[#8E8E93]'}`}>
                {m.sender === 'user' ? 'You' : 'TARS Mentor'}
              </div>
              <p>{m.text}</p>
              {m.citation && <button className="block mt-2 underline" onClick={()=>{setMentorDrawerOpen(false);onOpenCitation(m.citation!)}}>{m.citation.doc_title}</button>}
            </div>
          ))}
          {mentorLoading && (
            <div className="flex items-center gap-2.5 p-3.5 rounded-[16px] bg-[#F5F5F7] dark:bg-[#2C2C2E] mr-4">
              {[0, 1, 2].map((i) => (
                <span key={i} className="w-1.5 h-1.5 rounded-full bg-[#8E8E93] animate-pulse" style={{ animationDelay: `${i * 0.15}s` }} />
              ))}
              <span className="text-[12px] text-[#8E8E93]">Synthesising…</span>
            </div>
          )}
        </div>
      </Drawer>
    </div>
  );
};
