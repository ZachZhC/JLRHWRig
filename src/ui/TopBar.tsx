import { useEffect, useState } from 'react';

export type TestTab = 'window' | 'swm' | 'sws' | 'cwcm' | 'btaudio' | 'wdcm';

const TABS: { key: TestTab; label: string }[] = [
  { key: 'window', label: 'Windows Testing' },
  { key: 'swm', label: 'SWM Testing' },
  { key: 'sws', label: 'SWS Testing' },
  { key: 'cwcm', label: 'CWCM Testing' },
  { key: 'btaudio', label: 'WCCM-BT Testing' },
  { key: 'wdcm', label: 'WDCM Testing' },
];

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

interface TopBarProps {
  activeTab: TestTab;
  onTabChange: (tab: TestTab) => void;
  onConfigOpen: () => void;
}

export function TopBar({ activeTab, onTabChange, onConfigOpen }: TopBarProps) {
  const now = useClock();
  const time = now.toLocaleTimeString('zh-CN', { hour12: false });

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">
          <span>DP</span>
          <span>HW</span>
        </div>
        <div className="brand-text">
          <h1>DP-Hardware Team Rig</h1>
          <p>Test Version v0</p>
        </div>
      </div>

      <nav className="tabs" role="tablist" aria-label="Test pages">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            role="tab"
            aria-selected={activeTab === tab.key}
            className={`tab ${activeTab === tab.key ? 'is-active' : ''}`}
            onClick={() => onTabChange(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="topbar-right">
        <button
          type="button"
          className="chip chip-btn"
          onClick={onConfigOpen}
          title="XL2 channel configuration"
        >
          <span className="dot" />
          Config
        </button>
        <span className="clock">{time}</span>
      </div>
    </header>
  );
}
