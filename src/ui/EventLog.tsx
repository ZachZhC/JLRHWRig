import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getLdfStore } from '../domain/ldfStore';
import { windowLink } from '../domain/windowLink';
import { TraceFileBar } from './TraceFileBar';

/** Windows 页的 LIN Trace：默认加载随包的 ldf/window.ldf（DRDM/DRDSP）。 */
const ldf = getLdfStore('window');

function formatTime(ts: number) {
  return new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
}

export function EventLog() {
  const snap = useSyncExternalStore(windowLink.subscribe, windowLink.getSnapshot);
  const ldfSnap = useSyncExternalStore(ldf.subscribe, ldf.getSnapshot);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    ldf.init();
  }, []);

  const emptyText =
    snap.link === 'idle'
      ? 'Not connected — press Connect to start polling'
      : snap.link === 'connecting'
        ? 'Opening XL2 LIN channel…'
        : snap.link === 'error'
          ? 'Link failed — check the channel config'
          : 'Waiting for LIN frames…';

  return (
    <section className="card log">
      <div className="card-head">
        <h2>LIN Trace</h2>
        <div className="can-ctl">
          <button
            type="button"
            className="ghost"
            title={ldfSnap.status === 'ready' ? `Loaded: ${ldfSnap.fileName}` : 'Load an LDF for this page'}
            onClick={() => fileRef.current?.click()}
          >
            Input LDF
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => windowLink.clearFrames()}
            disabled={snap.frames.length === 0}
          >
            Clear
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".ldf,text/plain"
          className="trc-input"
          onChange={(e) => {
            const el = e.currentTarget;
            const f = el.files?.[0];
            if (f) ldf.loadFile(f);
            el.value = '';
          }}
        />
      </div>

      <TraceFileBar
        snap={ldfSnap}
        hint="Input LDF to decode frames"
        emptyLabel="No LDF"
        compact
      />

      <ul className="log-list">
        {snap.frames.length === 0 && <li className="log-empty">{emptyText}</li>}
        {snap.frames.map((frame) => (
          <li key={frame.key} className={`log-item is-${frame.tone}`}>
            <span className="log-time">{formatTime(frame.ts)}</span>
            <span className="log-door">{frame.dir}</span>
            <span className="log-body">
              <span className="log-title">
                {frame.idText !== '—' ? `${frame.idText} ` : ''}
                {frame.name}
              </span>
              {frame.detail && <span className="log-detail">{frame.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
