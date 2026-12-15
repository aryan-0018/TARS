import './landing.css';
import { Mark } from '../primitives/Mark';
import { Engraving } from './Engraving';
import { useState, type KeyboardEvent } from 'react';
import { Moon, Sun, ArrowRight, Layers, AudioLines, Scale, Compass, MessagesSquare, Cpu, ArrowUpRight, ArrowDown, FileText } from 'lucide-react';

interface LandingPageProps {
  onOpenAuth: (mode?: 'signin' | 'signup') => void;
  onLaunchDemo: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  hosted?: boolean;
}

const spaces = [
  [AudioLines, 'Calls', 'Capture what was promised.', 'Customer call · 04:12', '“We’ll send a calendar export by Friday.”'],
  [Scale, 'Decisions', 'Record what you chose and why.', 'Calendar export', 'Ship a downloadable file first so customers can use their existing calendars without linking an account.'],
  [Layers, 'Knowledge', 'Find the answer later.', 'Why did we choose a downloadable calendar file?', 'Customers can use it without connecting an account.'],
  [Cpu, 'Architecture', 'Review code against team rules.', 'Service boundaries', 'Send external requests through the service adapter.'],
  [MessagesSquare, 'Discussions', 'Discuss work by channel.', '# product', 'Can we include the calendar export in Friday’s release review?'],
  [Compass, 'Onboarding', 'Build a checklist for each role.', 'Day one', 'Read the product brief and review the latest team decisions.'],
] as const;

const calendarDecision = {
  source: 'Calendar export decision',
  excerpt: 'Ship a downloadable calendar file first. It works with the calendars customers already use and requires no account connection.',
};

export function LandingPage({ onOpenAuth, onLaunchDemo, theme, onToggleTheme, hosted = false }: LandingPageProps) {
  const [active, setActive] = useState(0);
  const [sourceOpen, setSourceOpen] = useState(false);

  function showWorkspace(index: number) {
    setActive(index);
    document.getElementById(`workspace-tab-${index}`)?.focus();
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % spaces.length; break;
      case 'ArrowLeft': next = (index + spaces.length - 1) % spaces.length; break;
      case 'Home': next = 0; break;
      case 'End': next = spaces.length - 1; break;
      default: return;
    }
    event.preventDefault();
    showWorkspace(next);
  }

  return <div className="cover" id="tars-home">
    <header className="cover-header">
      <a className="identity" href="#tars-home" aria-label="TARS home"><Mark /> TARS</a>
      {onToggleTheme && <button className="mode" aria-label="Toggle theme" aria-pressed={theme === 'dark'} onClick={onToggleTheme}>
        {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
      </button>}
      <button className="profile-link" onClick={() => onOpenAuth('signin')}>Open profile <ArrowUpRight size={16} aria-hidden="true" /></button>
    </header>
    <main className="cover-main">
      <section className="cover-hero" aria-labelledby="cover-title">
        <div className="intro">
          <h1 id="cover-title">{hosted ? 'Your team’s memory. In one workspace.' : 'Your team’s memory. On your computer.'}</h1>
          <p>Search team documents and past decisions, check where an answer came from, and turn call commitments into tasks.</p>
          <div className="choices">
            <button onClick={() => onOpenAuth('signup')}>Create workspace <ArrowRight size={17} aria-hidden="true" /></button>
            <button onClick={onLaunchDemo}>Explore demo <ArrowUpRight size={16} aria-hidden="true" /></button>
          </div>
        </div>
        <div className="plate" aria-hidden="true"><Engraving /></div>
        <a className="workspace-jump" href="#workspace-examples">See how TARS works <ArrowDown size={16} aria-hidden="true" /></a>
      </section>
      <section className="cover-directory" aria-labelledby="workspace-examples">
        <h2 id="workspace-examples" tabIndex={-1}>Workspaces</h2>
        <div className="workspace-tabs" role="tablist" aria-labelledby="workspace-examples">
          {spaces.map(([Icon, label], index) => <button
            key={label}
            id={`workspace-tab-${index}`}
            type="button"
            role="tab"
            aria-selected={active === index}
            aria-controls={`workspace-panel-${index}`}
            tabIndex={active === index ? 0 : -1}
            onKeyDown={event => moveTab(event, index)}
            onClick={() => setActive(index)}
          >
            <Icon size={19} strokeWidth={1.6} aria-hidden="true" />
            {label}
          </button>)}
        </div>
        {spaces.map(([, label, headline, question, reply], index) => <div
          className="workspace-preview"
          key={label}
          id={`workspace-panel-${index}`}
          role="tabpanel"
          aria-labelledby={`workspace-tab-${index}`}
          tabIndex={0}
          hidden={active !== index}
        >
          <h3>{headline}</h3>
          <div className="preview-sample">
            <small className="sr-only">Sample workspace</small>
            <strong>{question}</strong>
            <p>{reply}</p>
            {index < 2 && (
              <button className="preview-citation" onClick={() => showWorkspace(index + 1)}>
                {index === 0 ? 'See the decision' : 'Find the answer in Knowledge'} <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
            {label === 'Knowledge' && <>
              <button className="preview-citation" aria-expanded={sourceOpen} aria-controls="preview-source" onClick={() => setSourceOpen(open => !open)}>
                <FileText size={15} aria-hidden="true" /> {calendarDecision.source}
                <ArrowDown size={14} aria-hidden="true" />
              </button>
              <blockquote id="preview-source" className="preview-source" hidden={!sourceOpen}>{calendarDecision.excerpt}</blockquote>
            </>}
          </div>
        </div>)}
      </section>
    </main>
  </div>
}
