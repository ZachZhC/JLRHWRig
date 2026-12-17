/**
 * SWM (Steering Wheel Module) 真实 CAN FD 解码
 *
 * DBC：SWM_A_MOTION1_NCR26Q1_260306.dbc（随包默认 public/dbc/swm.dbc）
 *   - 通道：SWM_CANFD1_Ctrl / MOTION_1，CAN FD 500K 仲裁 + 2M 数据
 *   - 周期帧：0x46 EVC_SWM_PR1_M1_10ms（64 字节，10 ms）
 *
 * 页面 6 个监控面板全部来自 0x46 的解码结果：
 *   Gear          ← GSMDetentReq
 *   Turn Signal   ← DirectionIndSwitchPos2
 *   High Beam     ← MainBeamSwitch_Safety
 *   Front Wiper   ← WiperFrontCmd_Safety
 *   Rear Wiper    ← WiperRearCommand
 *   Fog Light     ← FoglightRequest
 * 没有收到帧 / 信号值无效时对应字段为 null，页面显示 —。
 */
import { parseHexBytes, signalValue, type DbcDatabase } from './dbc';

export type Gear = 'P' | 'R' | 'N' | 'D';
export type LeverGear = 'center' | 'up1' | 'up2' | 'down1' | 'down2';
export type TurnLever = 'off' | 'left' | 'right';
export type BeamLever = 'off' | 'flash' | 'high';
export type WiperState = 'off' | 'intermittent' | 'wash';

export interface SWMSnapshot {
  /** 收到并成功解码过至少一帧 0x46 */
  reported: boolean;
  /** 锁存档位：由 GSMDetentReq 的瞬时 detent 推导，Stable 时保持上一次档位 */
  gear: Gear | null;
  /** 怀挡当前 detent 位置 */
  leverGear: LeverGear | null;
  /** 转向灯开关 */
  turn: TurnLever | null;
  /** 远光 / 超车灯 */
  beam: BeamLever | null;
  /** 前雨刮命令 */
  frontWiper: WiperState | null;
  /** 后雨刮命令 */
  rearWiper: WiperState | null;
  /** 雾灯请求（0=Off，其余为按下次数，这里按 ON 显示） */
  fog: boolean | null;
}

export const SWM_FRAME_ID = 0x46;

export const EMPTY_SWM_SNAPSHOT: SWMSnapshot = {
  reported: false,
  gear: null,
  leverGear: null,
  turn: null,
  beam: null,
  frontWiper: null,
  rearWiper: null,
  fog: null,
};

/** 用一条 0x46 原始帧更新 SWM 快照（未定义的信号返回 null） */
export function decodeSwmFrame(db: DbcDatabase, rawData: string, prev: SWMSnapshot): SWMSnapshot {
  const msg = db.byKey.get(`s:${SWM_FRAME_ID}`);
  const bytes = parseHexBytes(rawData);
  if (!msg || bytes.length === 0) return prev;

  const v = (name: string): number | null => signalValue(msg, bytes, name);

  // ---- 怀挡：GSMDetentReq ----
  // 0 Initialisation, 1 U1, 2 U2, 3 Stable, 4 D1, 5 D2, 7 Fault
  const gearRaw = v('GSMDetentReq');
  let gear = prev.gear;
  let leverGear: LeverGear | null = null;
  switch (gearRaw) {
    case 1:
      leverGear = 'up1';
      gear = 'N';
      break;
    case 2:
      leverGear = 'up2';
      gear = 'R';
      break;
    case 3:
      leverGear = 'center';
      break;
    case 4:
      leverGear = 'down1';
      gear = 'N';
      break;
    case 5:
      leverGear = 'down2';
      gear = 'D';
      break;
    default:
      // 0=未初始化 / 7=故障 / null=未解码：显示 —
      gear = null;
      break;
  }

  // ---- 转向灯：DirectionIndSwitchPos2 ----
  // 0 Neutral, 1 LH Flashed, 2 LH Permanent, 3 RH Flashed, 4 RH Permanent
  const turnRaw = v('DirectionIndSwitchPos2');
  const turn: TurnLever | null =
    turnRaw === null
      ? null
      : turnRaw === 0
        ? 'off'
        : turnRaw === 1 || turnRaw === 2
          ? 'left'
          : turnRaw === 3 || turnRaw === 4
            ? 'right'
            : null;

  // ---- 远光/超车灯：MainBeamSwitch_Safety ----
  // 0 Neutral, 1 Flash, 2 N/A - Signal not available, 3 Toggle
  const beamRaw = v('MainBeamSwitch_Safety');
  const beam: BeamLever | null =
    beamRaw === 0 ? 'off' : beamRaw === 1 ? 'flash' : beamRaw === 3 ? 'high' : null;

  // ---- 前雨刮：WiperFrontCmd_Safety ----
  // 0 no request, 1 single detent - mist (one wipe), 2 double detent - wash
  const fwRaw = v('WiperFrontCmd_Safety');
  const frontWiper: WiperState | null =
    fwRaw === 0 ? 'off' : fwRaw === 1 ? 'intermittent' : fwRaw === 2 ? 'wash' : null;

  // ---- 后雨刮：WiperRearCommand ----
  // 0 no request, 1 Rear Wiper Request, 2 Rear Wash Request
  const rwRaw = v('WiperRearCommand');
  const rearWiper: WiperState | null =
    rwRaw === 0 ? 'off' : rwRaw === 1 ? 'intermittent' : rwRaw === 2 ? 'wash' : null;

  // ---- 雾灯：FoglightRequest ----
  // 0 Off, 1 First press, 2 Second press, 3 Third press
  const fogRaw = v('FoglightRequest');
  const fog: boolean | null =
    fogRaw === null ? null : fogRaw === 0 ? false : fogRaw >= 1 && fogRaw <= 3 ? true : null;

  return {
    reported: true,
    gear,
    leverGear,
    turn,
    beam,
    frontWiper,
    rearWiper,
    fog,
  };
}
