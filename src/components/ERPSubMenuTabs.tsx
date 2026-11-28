import React from 'react';

export interface ERPSubMenuTabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: number | string;
}

interface ERPSubMenuTabsProps {
  tabs: ERPSubMenuTabItem[];
  activeId: string;
  onChange: (id: string) => void;
  rightSlot?: React.ReactNode;
  className?: string;
}

export default function ERPSubMenuTabs({
  tabs,
  activeId,
  onChange,
  rightSlot,
  className = ''
}: ERPSubMenuTabsProps) {
  return (
    <div
      className={`w-full bg-white border border-slate-200/80 rounded-2xl p-1.5 shadow-2xs flex items-center justify-between gap-2 shrink-0 ${className}`}
    >
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1 min-w-0">
        {tabs.map((tab) => {
          const isActive = activeId === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'tab-brand-active font-bold'
                  : 'font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {tab.icon && (
                <span className={`shrink-0 flex items-center ${isActive ? 'text-white' : 'text-slate-400'}`}>
                  {tab.icon}
                </span>
              )}
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge !== null && tab.badge !== '' && (
                <span
                  className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-md tabular-nums leading-none ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {rightSlot && (
        <div className="shrink-0 flex items-center gap-2">
          {rightSlot}
        </div>
      )}
    </div>
  );
}
