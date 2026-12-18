import { memo, useEffect, useRef, useSyncExternalStore } from 'react';
import { getCanLink, type CanFrame } from '../domain/canLink';
import { channelConfig } from '../domain/channelConfig';
import { getDbcStore, type DbcPage } from '../domain/dbcStore';
import { TraceFileBar } from './TraceFileBar';

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function clock(at: number) {
  const d = new Date(at);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function fmtId(id: number) {
  return `0x${id.toString(16).toUpperCase().padStart(3, '0')}`;
}

function fmtData(data: string) {
  return (data.match(/../g) ?? []).join(' ');
}

function statusText(status: string) {
  switch (status) {
    case 'open': return 'Connected';
    case 'connecting': return 'Connecting…';
    case 'error': return 'Connection failed';
    default: return 'Not connected';
  }
}

/** 已渲染的行对象引用不变，memo 后刷新时只重渲染新帧，减少树莓派 CPU 占用 */
const FrameRow = memo(function FrameRow({ f }: { f: CanFrame }) {
  return (
    <li className={`can-frame is-${f.dir}`} title={`${f.kind} · flags=0x${f.flags.toString(16).toUpperCase()}`}>
      <span className="can-t">{clock(f.at)}</span>
      <span className="can-dir">{f.dir.toUpperCase()}</span>
      <span className="can-id">{fmtId(f.id)}</span>
      <span className="can-dlc">{f.dlc}</span>
      <span className="can-data">{fmtData(f.data)}</span>
    </li>
  );
});

/** memo：父页面（如 SWM 面板状态频繁变化）重渲染时不带动 200 行 Trace 重新 reconcile */
export const CanTrace = memo(function CanTrace({ page, title = 'CAN Trace' }: { page: DbcPage; title?: string }) {
  const link = getCanLink(page);
  const s = useSyncExternalStore(link.subscribe, link.getSnapshot);
  const cfg = useSyncExternalStore(channelConfig.subscribe, channelConfig.getSnapshot);
  const dbc = getDbcStore(page);
  const d = useSyncExternalStore(dbc.subscribe, dbc.getSnapshot);
  const connected = s.status === 'open' || s.status === 'connecting';
  const resolved = channelConfig.resolve(page);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    channelConfig.init();
  }, []);

  useEffect(() => {
    dbc.init();
  }, [dbc]);

  const emptyText = () => {
    if (s.status === 'error') return s.error;
    if (s.status === 'connecting') return 'Connecting…';
    if (s.status === 'open') return 'Connected, waiting for frames…';
    if (!resolved) return cfg.deviceError || 'XL2 not detected — check the USB connection';
    return `Ready — click Connect to open ${resolved.label}`;
  };

  return (
    <div className="sws-trace">
      <div className="sws-trace-head">
        <span className={`sws-trace-dot can-dot is-${s.status}`} />
        <span className="sws-trace-title">{title}</span>
        <span className="sws-trace-sub" title={s.error || undefined}>
          · {statusText(s.status)}
        </span>

        <div className="can-ctl">
          <span
            className={`can-target ${resolved ? '' : 'is-missing'}`}
            title={s.target || resolved?.selector || cfg.deviceError || 'Set the XL2 channel in Config'}
          >
            {resolved ? resolved.label : 'No XL2 channel'}
          </span>
          {connected ? (
            <button type="button" className="bta-btn is-mini is-warn" onClick={() => { void link.disconnect(); }}>
              Disconnect
            </button>
          ) : (
            <button
              type="button"
              className="bta-btn is-mini is-primary"
              disabled={!resolved}
              title={resolved ? `Open ${resolved.selector}` : 'XL2 not detected'}
              onClick={() => { void link.connect(); }}
            >
              Connect
            </button>
          )}
          <span className="can-count">RX {s.rx} / TX {s.tx}{s.gaps ? ` · lost ${s.gaps}` : ''}</span>
          <button type="button" className="bta-btn is-mini" onClick={() => link.clearFrames()}>
            Clear
          </button>
          <button
            type="button"
            className="bta-btn is-mini"
            title={d.status === 'ready' ? `Loaded: ${d.fileName}` : 'Load a DBC for this page'}
            onClick={() => fileRef.current?.click()}
          >
            Input DBC
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".dbc,text/plain"
            className="trc-input"
            onChange={(e) => {
              const el = e.currentTarget;
              const f = el.files?.[0];
              if (f) dbc.loadFile(f);
              el.value = '';
            }}
          />
        </div>
      </div>

      <TraceFileBar snap={d} hint="Input DBC to decode signals" emptyLabel="No DBC" />

      <div className="sws-trace-body">
        {s.frames.length === 0 ? (
          <div className="sws-trace-empty">{emptyText()}</div>
        ) : (
          <ul className="can-frames">
            {s.frames.map((f) => (
              <FrameRow key={f.seq} f={f} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
});
