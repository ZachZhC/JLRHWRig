import { useEffect, useRef, useSyncExternalStore } from 'react';
import { WindowBench } from '../domain/bench';
import { DOOR_IDS } from '../domain/doors';
import type { Direction, DoorId } from '../domain/types';
import { windowLink, type RockerState } from '../domain/windowLink';
import { DoorPanel } from './DoorPanel';
import { CarFigure } from './CarFigure';
import { DrdspPanel } from './DrdspPanel';
import { Telemetry } from './Telemetry';
import { EventLog } from './EventLog';

/** WindowBench 单实例（模块级，保证全应用共享，RAF 循环也只跑一份） */
const bench = new WindowBench();

/** 只有后门（左后 / 右后）在本开关 DRDSP 的两个拨杆上 */
const DRIVEN: DoorId[] = ['RL', 'RR'];

/** 拨杆请求 → 门窗动作；0 = Off 松开 */
function rockerAction(state: RockerState): { dir: Direction; stage: 'manual' | 'auto' } | null {
  switch (state) {
    case 1:
      return { dir: 'UP', stage: 'manual' };
    case 2:
      return { dir: 'UP', stage: 'auto' };
    case 3:
      return { dir: 'DOWN', stage: 'manual' };
    case 4:
      return { dir: 'DOWN', stage: 'auto' };
    default:
      return null;
  }
}

export function WindowPage() {
  const snapshot = useSyncExternalStore(bench.subscribe, bench.getSnapshot);
  const linkSnap = useSyncExternalStore(windowLink.subscribe, windowLink.getSnapshot);
  const live = linkSnap.link === 'open';
  const prev = useRef<{ live: boolean; RL: RockerState; RR: RockerState }>({
    live: false,
    RL: 0,
    RR: 0,
  });

  useEffect(() => {
    const p = prev.current;
    if (p.live !== live) {
      if (!live) {
        DRIVEN.forEach((id) => bench.stop(id));
        p.RL = 0;
        p.RR = 0;
      }
      p.live = live;
      if (!live) return;
    }
    if (!live) return;

    const apply = (id: 'RL' | 'RR', next: RockerState) => {
      if (p[id] === next) return;
      p[id] = next;
      const action = rockerAction(next);
      if (!action) {
        bench.release(id);
        return;
      }
      // 自动运行中反向拨动：先停掉当前自动，再按新方向走
      const door = bench.getSnapshot().doors.find((item) => item.id === id);
      if (door && door.auto && door.drive && door.drive !== action.dir) bench.stop(id);
      bench.press(id, action.dir, 'HARDWARE', action.stage);
    };

    apply('RL', linkSnap.rocker1);
    apply('RR', linkSnap.rocker2);
  }, [live, linkSnap.rocker1, linkSnap.rocker2]);

  return (
    <>
      <section className="stage" aria-label="Four-door window stage">
        {DOOR_IDS.map((id) => {
          const door = snapshot.doors.find((item) => item.id === id);
          if (!door) return null;
          return <DoorPanel key={id} door={door} available={DRIVEN.includes(id)} live={live} />;
        })}
        <CarFigure />
      </section>

      <aside className="side">
        <DrdspPanel />
        <Telemetry doors={snapshot.doors} live={live} />
        <EventLog />
      </aside>
    </>
  );
}
