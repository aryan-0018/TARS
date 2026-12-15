import React from 'react';

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  actions,
  className = '',
}) => {
  return (
    <header
      className={[
        'workspace-heading flex flex-col lg:flex-row lg:items-end justify-between gap-4',
        
        className,
      ].join(' ')}
    >
      <div className="max-w-3xl">
        <h1 className="text-[22px] sm:text-[26px] lg:text-[28px] font-bold tracking-tight text-black dark:text-white leading-[1.1]">
          <svg className="folio" aria-hidden="true" viewBox="0 0 76 44">
            {Array.from({length:29},(_,i)=>{
              const t=i/28;
              const h=title==='Calls'?7+28*Math.sin(t*Math.PI)**2*(.35+.65*Math.cos(11*t)**2)
                :title==='Architecture'?10+8*(Math.floor(i/6)%4)
                :title==='Decisions'?10+24*Math.abs(2*t-1)
                :title==='Discussions'?9+23*Math.sin(2*t*Math.PI)**2:6+31*t;
              const y=title==='Onboarding'||title==='Architecture'?41-h:22-h/2;
              return <path key={i} d={`M${6+i*2+y*-.32+9} ${y}l${-h*.32} ${h}`}
                stroke={i>=16&&i<=21?'var(--spot)':'currentColor'} strokeWidth="1.22"/>;
            })}
          </svg>{title}
        </h1>
        {description && (
          <p className="text-[13px] sm:text-[14px] text-[#6E6E73] dark:text-[#8E8E93] mt-1.5 leading-relaxed max-w-xl">
            {description}
          </p>
        )}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {actions}
        </div>
      )}
    </header>
  );
};
