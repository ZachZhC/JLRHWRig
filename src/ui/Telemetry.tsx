import { DOOR_META } from '../domain/doors';
import type { DoorSnapshot } from '../domain/types';

export function Telemetry({ doors, live }: { doors: DoorSnapshot[]; live: boolean }) {
  return (
    <section className="card telemetry">
      <div className="card-head">
        <h2>Window Status</h2>
        <span className={`tag ${live ? '' : 'is-off'}`}>{live ? 'LIVE' : 'OFFLINE'}</span>
      </div>

      <div className="tele-rows">
        {doors.map((door) => {
          const available = door.id === 'RL' || door.id === 'RR';
          const position = Math.round(door.position);
          const state = !available
            ? 'NO SIGNAL'
            : !live
              ? 'NO LINK'
              : door.moving
                ? door.auto
                  ? 'AUTO'
                  : 'MOVING'
                : 'IDLE';
          return (
            <div className={`tele-row ${available ? '' : 'is-offline'}`} key={door.id}>
              <span className="tele-id">{door.id}</span>
              <span className="tele-name">{DOOR_META[door.id].name}</span>
              <div className="tele-bar">
                <i style={{ width: `${available && live ? door.position : 0}%` }} />
              </div>
              <span className="tele-pos">
                {available && live ? `${String(position).padStart(2, '0')}%` : '—'}
              </span>
              <span className={`tele-st ${available && live && door.moving ? 'is-moving' : ''}`}>
                {state}
              </span>
            </div>
          );
        })}
      </div>

      <p className="card-note">
        Rear windows follow the real DRDSP rockers (LIN). Position is tracked from switch requests —
        DRDSP does not report motor position.
      </p>
    </section>
  );
}
