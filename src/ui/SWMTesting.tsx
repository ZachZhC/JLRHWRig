import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  EMPTY_SWM_SNAPSHOT,
  SWM_FRAME_ID,
  decodeSwmFrame,
  type SWMSnapshot,
} from '../domain/swm';
import { getCanLink } from '../domain/canLink';
import { getDbcStore } from '../domain/dbcStore';
import swsImage from '../assets/sws_switch.png';
import { CanTrace } from './CanTrace';

const canLink = getCanLink('swm');
const dbcStore = getDbcStore('swm');

/** 热点位置（百分比，相对于图片容器） */
interface Hotspot {
  id: string;
  label: string;
  /** x 百分比 */
  x: number;
  /** y 百分比 */
  y: number;
  /** 尺寸（px） */
  size?: number;
}

/** 所有热点 */
const HOTSPOTS: Hotspot[] = [
  // ===== 右侧怀挡（整体右移）=====
  { id: 'gear-up1',   label: 'Up 1 (N)',   x: 88, y: 32, size: 56 },
  { id: 'gear-up2',   label: 'Up 2 (R)',   x: 88, y: 20, size: 56 },
  { id: 'gear-down1', label: 'Down 1 (N)', x: 88, y: 62, size: 56 },
  { id: 'gear-down2', label: 'Down 2 (D)', x: 88, y: 74, size: 56 },
  { id: 'p-btn',      label: 'P Button',   x: 96, y: 50, size: 52 },

  // ===== 左侧组合开关 =====
  // 管柱上方：转向灯·上(右)、远光灯
  { id: 'turn-up',    label: 'Turn Right',        x: 25, y: 18, size: 44 },
  { id: 'high-beam',  label: 'High Beam (push)',  x: 18, y: 18, size: 40 },

  // 管柱下方：转向灯·下(左)、超车灯 —— 跟上方"隔岸管柱"而立
  { id: 'turn-down',  label: 'Turn Left',         x: 25, y: 82, size: 44 },
  { id: 'flash',      label: 'Flash (pull)',      x: 18, y: 88, size: 40 },

  // 雾灯
  { id: 'fog',        label: 'Fog Light',   x: 15, y: 35, size: 42 },

  // 后雨刮 → 两个档位（上：点刮，下：洗涤）
  { id: 'rear-wp-light',  label: 'Rear Wiper · Mist', x: 6, y: 40, size: 38 },
  { id: 'rear-wp-hard',   label: 'Rear Wiper · Wash', x: 6, y: 52, size: 38 },

  // 前雨刮 → 两个档位（上：点刮，下：洗涤）
  { id: 'front-wp-light', label: 'Front Wiper · Mist', x: 1, y: 70, size: 38 },
  { id: 'front-wp-hard',  label: 'Front Wiper · Wash', x: 1, y: 82, size: 38 },
];

/** 这个热点对应的状态是否"亮"（需要显示光晕） */
function isHotspotActive(id: string, s: SWMSnapshot): boolean {
  switch (id) {
    case 'gear-up1':       return s.leverGear === 'up1';
    case 'gear-up2':       return s.leverGear === 'up2';
    case 'gear-down1':     return s.leverGear === 'down1';
    case 'gear-down2':     return s.leverGear === 'down2';
    case 'p-btn':          return false;
    case 'turn-up':        return s.turn === 'right';
    case 'turn-down':      return s.turn === 'left';
    case 'flash':          return s.beam === 'flash';
    case 'high-beam':      return s.beam === 'high';
    case 'front-wp-light': return s.frontWiper === 'intermittent';
    case 'front-wp-hard':  return s.frontWiper === 'wash';
    case 'rear-wp-light':  return s.rearWiper === 'intermittent';
    case 'rear-wp-hard':   return s.rearWiper === 'wash';
    case 'fog':            return s.fog === true;
    default: return false;
  }
}

function sameSwmSnapshot(a: SWMSnapshot, b: SWMSnapshot): boolean {
  return (
    a.reported === b.reported &&
    a.gear === b.gear &&
    a.leverGear === b.leverGear &&
    a.turn === b.turn &&
    a.beam === b.beam &&
    a.frontWiper === b.frontWiper &&
    a.rearWiper === b.rearWiper &&
    a.fog === b.fog
  );
}

export function SWMTesting() {
  // 只订阅连接状态字符串：Trace 批量刷新不会带动整页重渲染
  const status = useSyncExternalStore(canLink.subscribe, () => canLink.getSnapshot().status);
  const dbc = useSyncExternalStore(dbcStore.subscribe, dbcStore.getSnapshot);
  const [snap, setSnap] = useState<SWMSnapshot>(EMPTY_SWM_SNAPSHOT);
  const snapRef = useRef(snap);
  const rafRef = useRef<number | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);

  useEffect(() => {
    dbcStore.init();
  }, []);

  // 断开/重连中清空面板
  useEffect(() => {
    if (status === 'open') return;
    snapRef.current = EMPTY_SWM_SNAPSHOT;
    setSnap(EMPTY_SWM_SNAPSHOT);
  }, [status]);

  // 0x46 帧到达即解码（不经过 Trace 的批量缓冲）；所有帧都按顺序更新状态机，
  // 但 React 渲染合并到每帧最多一次（rAF），快速拨动档杆时不会堆积多次整页重渲染造成卡滞。
  useEffect(() => {
    const db = dbc.data;
    if (!db) return;
    const apply = (data: string) => {
      const next = decodeSwmFrame(db, data, snapRef.current);
      if (sameSwmSnapshot(next, snapRef.current)) return;
      snapRef.current = next;
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          setSnap(snapRef.current);
        });
      }
    };
    const unsubscribe = canLink.subscribeFrames((f) => {
      if (f.dir !== 'rx' || f.id !== SWM_FRAME_ID) return;
      if (canLink.getSnapshot().status !== 'open') return;
      apply(f.data);
    });
    // DBC 就绪前缓冲区里已有的 0x46 帧补解一次（按到达顺序推出存档位）
    if (!snapRef.current.reported) {
      canLink
        .getSnapshot()
        .frames.filter((f) => f.dir === 'rx' && f.id === SWM_FRAME_ID)
        .sort((a, b) => a.seq - b.seq)
        .forEach((f) => apply(f.data));
    }
    return () => {
      unsubscribe();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [dbc.data]);

  // 断开/未上报时显示 —
  const view = status === 'open' ? snap : EMPTY_SWM_SNAPSHOT;

  return (
    <div className="swm-page">
      {/* ===== 上半：图片 + 状态热点 ===== */}
      <section className="swm-stage" aria-label="SWM combination switch view">
        <div className="swm-img-wrap">
          <img src={swsImage} alt="Steering Wheel Module Switch" className="swm-img" draggable={false} />

          {/* 热点只反映真实解码状态，不再承担模拟点击 */}
          <div className="swm-overlay">
            {HOTSPOTS.map((h) => {
              const active = isHotspotActive(h.id, view);
              return (
                <div
                  key={h.id}
                  className={`hotspot ${active ? 'is-on' : ''} ${hoverId === h.id ? 'is-hover' : ''}`}
                  style={{
                    left: `${h.x}%`,
                    top: `${h.y}%`,
                    width: h.size ? `${h.size}px` : '44px',
                    height: h.size ? `${h.size}px` : '44px',
                    transform: 'translate(-50%, -50%)',
                  }}
                  title={h.label}
                  onMouseEnter={() => setHoverId(h.id)}
                  onMouseLeave={() => setHoverId(null)}
                >
                  {active && <span className="hotspot-glow" />}
                  {hoverId === h.id && <span className="hotspot-label">{h.label}</span>}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===== 下半：状态监控面板 ===== */}
      <section className="swm-monitors" aria-label="SWM input state">
        <MonitorPanel title="Gear" accent="#2fd5c3">
          <GearMonitor gear={view.gear} lever={view.leverGear} />
        </MonitorPanel>

        <MonitorPanel title="Turn Signal" accent="#2fd5c3">
          <SimpleMonitor value={view.turn ?? '—'} />
        </MonitorPanel>

        <MonitorPanel title="High Beam / Flash" accent="#2fd5c3">
          <SimpleMonitor value={view.beam ?? '—'} />
        </MonitorPanel>

        <MonitorPanel title="Front Wiper" accent="#2fd5c3">
          <SimpleMonitor value={view.frontWiper ?? '—'} />
        </MonitorPanel>

        <MonitorPanel title="Rear Wiper" accent="#2fd5c3">
          <SimpleMonitor value={view.rearWiper ?? '—'} />
        </MonitorPanel>

        <MonitorPanel title="Fog Light" accent="#2fd5c3">
          <SimpleMonitor value={view.fog === null ? '—' : view.fog ? 'on' : 'off'} />
        </MonitorPanel>
      </section>

      {/* CAN Trace 窗口 */}
      <CanTrace page="swm" />
    </div>
  );
}

// ========== 辅助组件 ==========

function MonitorPanel({
  title,
  accent,
  children,
}: {
  title: string;
  accent: string;
  children: React.ReactNode;
}) {
  return (
    <div className="monitor" style={{ ['--accent' as any]: accent }}>
      <div className="monitor-head">
        <span className="monitor-dot" />
        <span className="monitor-title">{title}</span>
      </div>
      <div className="monitor-body">{children}</div>
    </div>
  );
}

function SimpleMonitor({ value }: { value: string }) {
  const colorMap: Record<string, string> = {
    P: '#f2b24c', R: '#ff6b6b', N: '#9fe9e0', D: '#7aa2ff',
    off: '#5a6a7b', on: '#e8d96a', '—': '#5a6a7b',
    flash: '#7aa2ff', high: '#b5c6ff',
    left: '#ff8c42', right: '#ff8c42',
    intermittent: '#9fe9e0', wash: '#f2b24c',
  };
  const c = colorMap[value] ?? '#9fe9e0';
  return (
    <div
      key={value}
      className="monitor-value flash"
      style={{ color: c, textShadow: `0 0 12px ${c}55` }}
    >
      {value.toUpperCase()}
    </div>
  );
}

function GearMonitor({ gear, lever }: { gear: string | null; lever: string | null }) {
  const gearColors: Record<string, string> = {
    P: '#f2b24c', R: '#ff6b6b', N: '#9fe9e0', D: '#7aa2ff',
  };
  const leverMap: Record<string, string> = {
    center: '—', up1: '↗ 1 detent', up2: '⇧ 2 detents', down1: '↘ 1 detent', down2: '⇩ 2 detents',
  };
  const g = gear ?? '—';
  const c = gearColors[g] ?? '#5a6a7b';
  return (
    <div className="gear-monitor">
      <div key={g} className="gear-big flash" style={{ color: c, textShadow: `0 0 20px ${c}77` }}>
        {g}
      </div>
      <div key={lever ?? '—'} className="gear-lever flash">
        Lever: {lever ? leverMap[lever] ?? '—' : '—'}
      </div>
    </div>
  );
}

