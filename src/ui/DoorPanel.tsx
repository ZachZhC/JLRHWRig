import { DOOR_META } from '../domain/doors';
import type { DoorSnapshot } from '../domain/types';

interface DoorPanelProps {
  door: DoorSnapshot;
  /** 该车门是否有本页 LIN 链路上的输入（只有 RL / RR 有拨杆） */
  available: boolean;
  /** LIN 链路是否已连接 */
  live: boolean;
}

export function DoorPanel({ door, available, live }: DoorPanelProps) {
  const meta = DOOR_META[door.id];
  const active = available && live;
  const closing = active && door.drive === 'UP';
  const opening = active && door.drive === 'DOWN';
  const stateLabel = !available
    ? 'NO SIGNAL'
    : !live
      ? 'NO LINK'
      : door.moving
        ? door.auto
          ? 'AUTO'
          : 'MAN'
        : 'IDLE';

  return (
    <article
      className={`door door-${door.id.toLowerCase()} ${active && door.moving ? 'is-moving' : ''} ${
        available ? '' : 'is-offline'
      }`}
      aria-label={`${door.id} ${meta.name}`}
    >
      <div className="door-head">
        <span className="door-id">{door.id}</span>
        <span className="door-name">{meta.name}</span>
        <span className="door-keys door-source">
          {!available ? 'NO SIGNAL' : door.id === 'RL' ? 'ROCKER 1' : 'ROCKER 2'}
        </span>
      </div>

      <div className="door-shell">
        <div className="aperture">
          <div
            className="glass"
            style={{ transform: `translateY(${(100 - door.position).toFixed(2)}%)` }}
          >
            <div className="glass-glare" />
          </div>
          <div className="aperture-shade" />
        </div>

        <div className="belt" />

        <div className="trim">
          <span className="handle" aria-hidden="true" />
          <div className="rocker" aria-hidden="true">
            <div className="rocker-row">
              <span className={`rocker-btn ${closing && !door.auto ? 'is-active' : ''}`}>
                <span className="glyph">&#9650;</span>
                <span className="stage-tag">M</span>
              </span>
              <span className={`rocker-btn ${closing && door.auto ? 'is-active' : ''}`}>
                <span className="glyph">&#9650;</span>
                <span className="stage-tag">A</span>
              </span>
            </div>
            <div className="rocker-row">
              <span className={`rocker-btn ${opening && !door.auto ? 'is-active' : ''}`}>
                <span className="glyph">&#9660;</span>
                <span className="stage-tag">M</span>
              </span>
              <span className={`rocker-btn ${opening && door.auto ? 'is-active' : ''}`}>
                <span className="glyph">&#9660;</span>
                <span className="stage-tag">A</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="door-foot">
        <span className="pos">{available && live ? `${Math.round(door.position)}%` : '—'}</span>
        <span className={`st ${active && door.moving ? 'is-moving' : ''}`}>{stateLabel}</span>
      </div>
    </article>
  );
}
