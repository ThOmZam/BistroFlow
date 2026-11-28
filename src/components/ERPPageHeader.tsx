import React from 'react';

export interface ERPPageHeaderProps {
  icon: React.ReactNode;
  iconBg?: string;
  title: string;
  subtitle: string;
  badge?: string;
  actions?: React.ReactNode;
}

export default function ERPPageHeader({
  icon,
  iconBg = 'bg-brand-soft text-brand border-brand-soft',
  title,
  subtitle,
  badge,
  actions
}: ERPPageHeaderProps) {
  return (
    <header className="bg-white border border-slate-200/80 rounded-2xl px-5 sm:px-6 py-4 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3.5 min-w-0">
        <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${iconBg}`}>
          {icon}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 leading-tight truncate">
              {title}
            </h1>
            {badge && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-brand-soft text-brand shrink-0">
                {badge}
              </span>
            )}
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mt-0.5 truncate">
            {subtitle}
          </p>
        </div>
      </div>

      {actions && (
        <div className="flex items-center gap-2 flex-wrap shrink-0 self-end sm:self-auto">
          {actions}
        </div>
      )}
    </header>
  );
}
