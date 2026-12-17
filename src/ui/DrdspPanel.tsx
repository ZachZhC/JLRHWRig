import { useSyncExternalStore } from 'react';
import { channelConfig } from '../domain/channelConfig';
import { ROCKER_LABELS, windowLink } from '../domain/windowLink';

export function DrdspPanel() {
  const snap = useSyncExternalStore(windowLink.subscribe, windowLink.getSnapshot);
  const cfg = useSyncExternalStore(channelConfig.subscribe, channelConfig.getSnapshot);
  const resolved = channelConfig.resolve('window');
  const live = snap.link === 'open';
  const linkText =
    snap.link === 'open'
      ? 'LIN connected'
      : snap.link === 'connecting'
        ? 'Connecting…'
        : snap.link === 'error'
          ? 'Link failed'
          : 'LIN disconnected';

  return (
    <section className="card drdsp">
      <div className="card-head">
        <h2>DRDSP Switch Panel</h2>
        <button
          type="button"
          className={`ghost drdsp-connect ${live ? 'is-on' : ''}`}
          onClick={() => (live ? windowLink.disconnect() : windowLink.connect())}
          disabled={snap.link === 'connecting'}
        >
          {live ? 'Disconnect' : 'Connect'}
        </button>
      </div>

      <div className="drdsp-rows">
        <div className="drdsp-row">
          <span className="drdsp-k">Link</span>
          <span
            className={`drdsp-v ${live ? 'is-open' : snap.link === 'error' ? 'is-err' : ''}`}
            title={snap.linkError ?? undefined}
          >
            {linkText}
          </span>
        </div>
        <div className="drdsp-row">
          <span className="drdsp-k">Channel</span>
          <span className="drdsp-v mono" title={resolved?.selector ?? 'No XL2 channel configured'}>
            {resolved ? resolved.label : 'No XL2 channel'}
          </span>
        </div>
        <div className="drdsp-row">
          <span className="drdsp-k">Part No</span>
          <span className="drdsp-v mono">{snap.partNo || '—'}</span>
        </div>
        <div className="drdsp-row">
          <span className="drdsp-k">Rockers</span>
          <span className="drdsp-v mono">
            R1 {ROCKER_LABELS[snap.rocker1]} · R2 {ROCKER_LABELS[snap.rocker2]}
          </span>
        </div>
      </div>

      <div className="drdsp-bl">
        <span className="drdsp-k">Backlight</span>
        <button
          type="button"
          className={`bl-switch ${snap.backlightStatus ? 'is-on' : ''}`}
          onClick={() => windowLink.setBacklightStatus(snap.backlightStatus ? 0 : 1)}
          aria-pressed={snap.backlightStatus === 1}
          disabled={!live}
        >
          {snap.backlightStatus ? 'ON' : 'OFF'}
        </button>
        <input
          className="bl-range"
          type="range"
          min={0}
          max={254}
          step={1}
          value={snap.backlightIntensity}
          onChange={(e) => windowLink.setBacklightIntensity(Number(e.target.value))}
          aria-label="Switch backlight intensity"
          disabled={!live}
        />
        <span className="drdsp-bl-val mono">{snap.backlightIntensity}</span>
      </div>

      {snap.linkError && <p className="drdsp-err">{snap.linkError}</p>}
      <p className="card-note">
        LIN 2.1 · 9600 bps · enhanced checksum.
        {cfg.device ? ` XL2 ${cfg.device.product} SN ${cfg.device.serial}` : ''}
      </p>
    </section>
  );
}
