/**
 * WDCM (Wireless Charging Module) 双路真实 CAN 信号解码
 *
 * CAN 1 / BO（WDCM_BO_Ctrl，Classic CAN 500K）：
 *   0x1A4 WDCM_PR_GW_1（120 ms）
 *     AnalogSensingResult / DeviceChargeLevel / LPAPDeviceDetected / LPCDDeviceDetected /
 *     NfcDiscoveryDeviceCount / WDCFault
 *
 * CAN 2 / SHAKA（WDCM_SHAKA_Ctrl，CAN FD 500K / 2M）：
 *   0x123 EVC_WDCM_SP1_SH：IntContlessDevDetails / NFCPollingControlAck
 *   0x70  EVC_PKCM_PR1_SK_20ms（PKCM 发出，WDCM 接收）：PaaKSystemStatus
 *
 * 未收到对应帧 / 信号值不在定义内时字段为 null，页面显示 —。
 *
 * 页面顶部测试控制发送：
 *   TEST ON  → 两路 CAN 各每隔 500 ms 发 NM（0x59E，BO = GWM NM，SHAKA = BCMA NM）
 *   PowerMode / LimitedPowerMode → CAN 1 每隔 40 ms 发 0xB4 EVC_BCMA_PR06_BO_40（DBC 的 BO_ 180）
 *   KeyScanImminent → CAN 1 每隔 1000 ms 发 0x3FB Virtual_RFA_PR_GW_1（1 bit）
 *   SOTAPrepRequest → CAN 2 每隔 40 ms 发 0x0A0 EVC_BCMA_PR1_SK_40ms（CAN FD 64 字节，2 bit）
 *   PKCM 仿真 → CAN 2 发 0x121 EVC_PKCM_SP1_SK（NFC 轮询控制，40 ms）与
 *                0x70 EVC_PKCM_PR1_SK_20ms（PaaKSystemStatus，20 ms）
 */
import { parseHexBytes, setSignalRaw, signalValue, type DbcDatabase } from './dbc';

export const WDCM_BO_FRAME_ID = 0x1a4;
export const WDCM_SP_FRAME_ID = 0x123;
export const WDCM_PAK_FRAME_ID = 0x70;

export type WdcmAnalogSensing = 'none' | 'nfc' | 'phone' | 'unknown';
export type WdcmChargeLevel = 'not_charging' | 'charging' | 'fully_charged' | 'undefined';
export type WdcmFault = 'no_fault' | 'high_temp' | 'foreign_object' | 'undefined';
export type WdcmDeviceLink = 'none' | 'connected' | 'resetting';
export type WdcmNfcPollingAck = 'off' | 'lpcd' | 'pairing' | 'authorisation' | 'transport';
export type WdcmPaakStatus =
  | 'unknown'
  | 'unpaired'
  | 'pairing'
  | 'paired'
  | 'standby'
  | 'blocked'
  | 'secure';

export interface WdcmBoSnapshot {
  /** 收到并成功解码过至少一帧 0x1A4 */
  reported: boolean;
  /** 模拟传感结果：无设备 / NFC 卡 / 手机 / 未知 */
  analog: WdcmAnalogSensing | null;
  /** 充电状态：未充电 / 充电中 / 充满 / 未定义 */
  charge: WdcmChargeLevel | null;
  /** 低功耗模拟 ping 是否检测到设备 */
  lpapDetected: boolean | null;
  /** 低功耗卡检测（NFC） */
  lpcdDetected: boolean | null;
  /** NFC 发现到的设备数量（0–7） */
  nfcCount: number | null;
  /** 无线充电故障：无故障 / 高温 / 异物 / 未定义 */
  fault: WdcmFault | null;
}

export interface WdcmShakaSnapshot {
  /** 收到并成功解码过至少一帧 0x123 EVC_WDCM_SP1_SH */
  spReported: boolean;
  /** 收到并成功解码过至少一帧 0x70 EVC_PKCM_PR1_SK_20ms */
  paakReported: boolean;
  /** 与贴近设备（NFC）的通信状态 */
  deviceLink: WdcmDeviceLink | null;
  /** NFC 轮询模式应答 */
  nfcPollingAck: WdcmNfcPollingAck | null;
  /** Phone As Key 系统状态 */
  paakStatus: WdcmPaakStatus | null;
}

export interface WdcmSnapshot {
  bo: WdcmBoSnapshot;
  shaka: WdcmShakaSnapshot;
}

export const EMPTY_WDCM_BO: WdcmBoSnapshot = {
  reported: false,
  analog: null,
  charge: null,
  lpapDetected: null,
  lpcdDetected: null,
  nfcCount: null,
  fault: null,
};

export const EMPTY_WDCM_SHAKA: WdcmShakaSnapshot = {
  spReported: false,
  paakReported: false,
  deviceLink: null,
  nfcPollingAck: null,
  paakStatus: null,
};

export const EMPTY_WDCM_SNAPSHOT: WdcmSnapshot = {
  bo: EMPTY_WDCM_BO,
  shaka: EMPTY_WDCM_SHAKA,
};

const ANALOG_VALUES: Record<number, WdcmAnalogSensing> = {
  0: 'none',
  1: 'nfc',
  2: 'phone',
  3: 'unknown',
};

const CHARGE_VALUES: Record<number, WdcmChargeLevel> = {
  0: 'not_charging',
  1: 'charging',
  2: 'fully_charged',
  3: 'undefined',
};

const FAULT_VALUES: Record<number, WdcmFault> = {
  0: 'no_fault',
  1: 'high_temp',
  2: 'foreign_object',
  3: 'undefined',
};

const LINK_VALUES: Record<number, WdcmDeviceLink> = {
  0: 'none',
  1: 'connected',
  2: 'resetting',
};

const POLLING_VALUES: Record<number, WdcmNfcPollingAck> = {
  0: 'off',
  1: 'lpcd',
  2: 'pairing',
  3: 'authorisation',
  4: 'transport',
};

const PAAK_VALUES: Record<number, WdcmPaakStatus> = {
  0: 'unknown',
  1: 'unpaired',
  2: 'pairing',
  3: 'paired',
  4: 'standby',
  5: 'blocked',
  6: 'secure',
};

function mapEnum<T extends string>(raw: number | null, table: Record<number, T>): T | null {
  if (raw === null) return null;
  return table[raw] ?? null;
}

function mapBool(raw: number | null): boolean | null {
  if (raw === null) return null;
  if (raw === 0) return false;
  if (raw === 1) return true;
  return null;
}

function sameBo(a: WdcmBoSnapshot, b: WdcmBoSnapshot): boolean {
  return (
    a.reported === b.reported &&
    a.analog === b.analog &&
    a.charge === b.charge &&
    a.lpapDetected === b.lpapDetected &&
    a.lpcdDetected === b.lpcdDetected &&
    a.nfcCount === b.nfcCount &&
    a.fault === b.fault
  );
}

function sameShaka(a: WdcmShakaSnapshot, b: WdcmShakaSnapshot): boolean {
  return (
    a.spReported === b.spReported &&
    a.paakReported === b.paakReported &&
    a.deviceLink === b.deviceLink &&
    a.nfcPollingAck === b.nfcPollingAck &&
    a.paakStatus === b.paakStatus
  );
}

/** 用一条 BO 0x1A4 原始帧更新 WDCM 充电/传感快照 */
export function decodeWdcmBoFrame(
  db: DbcDatabase,
  rawData: string,
  prev: WdcmBoSnapshot,
): WdcmBoSnapshot {
  const msg = db.byKey.get(`s:${WDCM_BO_FRAME_ID}`);
  const bytes = parseHexBytes(rawData);
  if (!msg || bytes.length === 0) return prev;
  const v = (name: string) => signalValue(msg, bytes, name);

  const countRaw = v('NfcDiscoveryDeviceCount');
  const nfcCount =
    countRaw !== null && Number.isFinite(countRaw) && countRaw >= 0 && countRaw <= 7
      ? countRaw
      : null;

  const next: WdcmBoSnapshot = {
    reported: true,
    analog: mapEnum(v('AnalogSensingResult'), ANALOG_VALUES),
    charge: mapEnum(v('DeviceChargeLevel'), CHARGE_VALUES),
    lpapDetected: mapBool(v('LPAPDeviceDetected')),
    lpcdDetected: mapBool(v('LPCDDeviceDetected')),
    nfcCount,
    fault: mapEnum(v('WDCFault'), FAULT_VALUES),
  };
  return sameBo(prev, next) ? prev : next;
}

/** 用一条 SHAKA 原始帧（0x123 或 0x70）更新 Phone As Key / NFC 轮询快照 */
export function decodeWdcmShakaFrame(
  db: DbcDatabase,
  frameId: number,
  rawData: string,
  prev: WdcmShakaSnapshot,
): WdcmShakaSnapshot {
  if (frameId !== WDCM_SP_FRAME_ID && frameId !== WDCM_PAK_FRAME_ID) return prev;
  const msg = db.byKey.get(`s:${frameId}`);
  const bytes = parseHexBytes(rawData);
  if (!msg || bytes.length === 0) return prev;
  const v = (name: string) => signalValue(msg, bytes, name);

  const next: WdcmShakaSnapshot =
    frameId === WDCM_SP_FRAME_ID
      ? {
          ...prev,
          spReported: true,
          deviceLink: mapEnum(v('IntContlessDevDetails'), LINK_VALUES),
          nfcPollingAck: mapEnum(v('NFCPollingControlAck'), POLLING_VALUES),
        }
      : {
          ...prev,
          paakReported: true,
          paakStatus: mapEnum(v('PaaKSystemStatus'), PAAK_VALUES),
        };
  return sameShaka(prev, next) ? prev : next;
}

/* ===================== 测试控制：NM / 网络信号发送 ===================== */

function formatFrameBytes(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
}

/**
 * 发送前把各信号对应的 `<Signal>_UB` 更新位（若同一报文里存在）置 1，
 * 与信号值随动更新；当前 DBC 未定义对应 UB 时自动跳过。
 */
function applyUpdateBits(
  db: DbcDatabase | null | undefined,
  frameId: number,
  bytes: Uint8Array,
  signalNames: string[],
): void {
  if (!db) return;
  const msg = db.byKey.get(`s:${frameId}`);
  if (!msg) return;
  for (const name of signalNames) {
    const ub = msg.signals.find((s) => s.name === `${name}_UB`);
    if (ub) setSignalRaw(ub, bytes, 1);
  }
}

/** 两路 CAN 的唤醒 NM：CAN 1 = BO GWM NM，CAN 2 = SHAKA BCMA NM（均为 0x59E，DLC 8） */
export const WDCM_NM_ID = '0x59E';
/** AUTOSAR NM：CBV=0x10 active wakeup + source node id 0x01 */
export const WDCM_NM_DATA = '10 01 00 00 00 00 00 00';
export const WDCM_NM_INTERVAL_MS = 500;

/** CAN 1 BO：0xB4 EVC_BCMA_PR06_BO_40（DBC 的 BO_ 180 为十进制，40 ms），PowerMode 为 Motorola 20|5 */
export const WDCM_POWER_MODE_ID = '0xB4';
export const WDCM_POWER_MODE_INTERVAL_MS = 40;

/** VAL_ 180 PowerMode 枚举（与 public/dbc/wdcm.dbc 的 VAL_ 一致） */
export const POWER_MODE_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'KeyOut' },
  { value: 1, label: 'KeyRecentlyOut' },
  { value: 2, label: 'KeyApproved_0' },
  { value: 3, label: 'PostAccessory_0' },
  { value: 4, label: 'Accessory_1' },
  { value: 5, label: 'PostIgnition_1' },
  { value: 6, label: 'IgnitionOn_2' },
  { value: 7, label: 'Running_2' },
  { value: 9, label: 'Crank_3' },
];

/** VAL_ 180 LimitedPowerMode 枚举 */
export const LIMITED_POWER_MODE_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'False' },
  { value: 1, label: 'True' },
];

/**
 * 构造 0xB4 帧的 8 字节数据：PowerMode 占 byte2 的 bit4..0（Motorola 起始位 20、5 bit），
 * LimitedPowerMode 占 byte4 的 bit2（Motorola 起始位 34、1 bit），其余位填 0。
 */
export function encodeWdcmPowerModeFrame(
  value: number,
  limitedPowerMode = 0,
  db?: DbcDatabase | null,
): string {
  const raw = Number.isFinite(value) ? Math.max(0, Math.min(31, Math.trunc(value))) : 0;
  const bytes = new Uint8Array(8);
  bytes[2] = raw & 0x1f;
  if (limitedPowerMode) bytes[4] |= 0x04;
  applyUpdateBits(db, 0xb4, bytes, ['PowerMode', 'LimitedPowerMode']);
  return formatFrameBytes(bytes);
}

/** CAN 1 BO：0x3FB (1019) Virtual_RFA_PR_GW_1（1000 ms），KeyScanImminent 为 Motorola 48|1（byte6 bit0） */
export const WDCM_KEY_SCAN_ID = '0x3FB';
export const WDCM_KEY_SCAN_INTERVAL_MS = 1000;

/** VAL_ 1019 KeyScanImminent 枚举 */
export const KEY_SCAN_IMMINENT_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'No key scan (pads on)' },
  { value: 1, label: 'Key scan imminent' },
];

/** 构造 0x3FB 帧的 8 字节数据：KeyScanImminent 占 byte6 bit0，其余位填 0 */
export function encodeKeyScanImminentFrame(value: number, db?: DbcDatabase | null): string {
  const bytes = new Uint8Array(8);
  if (value & 1) bytes[6] = 0x01;
  applyUpdateBits(db, 0x3fb, bytes, ['KeyScanImminent']);
  return formatFrameBytes(bytes);
}

/** CAN 2 SHAKA：0x0A0 (160) EVC_BCMA_PR1_SK_40ms（CAN FD 64 字节，40 ms），SOTAPrepRequest 为 Motorola 73|2 */
export const WDCM_SOTA_PREP_ID = '0x0A0';
export const WDCM_SOTA_PREP_INTERVAL_MS = 40;

/** VAL_ 160 SOTAPrepRequest 枚举 */
export const SOTA_PREP_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'Not required / completed' },
  { value: 1, label: 'Request for SOTA install' },
  { value: 2, label: 'SOTA in progress' },
  { value: 3, label: 'SOTA in progress (HV)' },
];

/**
 * 构造 0x0A0 EVC_BCMA_PR1_SK_40ms 的 64 字节 CAN FD 数据：
 * SOTAPrepRequest 占 byte9 的 bit1..0（Motorola 起始位 73、2 bit），其余位（含 CarMode）填 0。
 */
export function encodeSotaPrepFrame(value: number, db?: DbcDatabase | null): string {
  const raw = Number.isFinite(value) ? Math.max(0, Math.min(3, Math.trunc(value))) : 0;
  const bytes = new Uint8Array(64);
  bytes[9] = raw & 0x03;
  applyUpdateBits(db, 0x0a0, bytes, ['SOTAPrepRequest']);
  return formatFrameBytes(bytes);
}

/* ===================== PKCM 仿真（SHAKA CAN FD 64 字节） ===================== */

/** CAN 2 SHAKA：0x121 (289) EVC_PKCM_SP1_SK（PKCM 发出，WDCM 接收；OnChange 事件帧，非周期） */
export const WDCM_PKCM_SP1_ID = '0x121';
/** OnChange 帧：信号变化时连发 3 帧确认后停止 */
export const WDCM_PKCM_SP1_BURST_COUNT = 3;
export const WDCM_PKCM_SP1_BURST_INTERVAL_MS = 20;

/** 0x121 各信号本帧是否更新；只有更新项对应的 UB 位才置 1 */
export interface PkcmSp1UpdateFlags {
  pollingControl?: boolean;
  pollingTargeted?: boolean;
  tearDown?: boolean;
}

/** VAL_ 289 NFCPollingControl / NFCPollingControlTargeted 枚举 */
export const NFC_POLLING_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'Polling Off' },
  { value: 1, label: 'Polling LPCD' },
  { value: 2, label: 'Pairing Polling' },
  { value: 3, label: 'Authorisation Polling' },
  { value: 4, label: 'Transport Authorisation' },
];

/** VAL_ 289 IntNFCTearDwnAndReset 枚举 */
export const NFC_TEAR_DOWN_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'Initialisation' },
  { value: 1, label: 'Teardown and reset' },
];

/**
 * 构造 0x121 EVC_PKCM_SP1_SK 的 64 字节 CAN FD 数据（按 wdcm2.dbc）：
 *   UID bytes0..9 = FF、UIDLength byte10 = 0（不指定卡片）
 *   NFCPollingControlTargeted 90|3 → byte11 bit2..0
 *   NFCPollingControl 115|3 → byte14 bit3..1，NFCPollingControl_UB(116) byte14 bit4
 *   NFCPollingTargetedGp_UB(127) → byte15 bit7（Targeted + UID + UIDLength 组有效位）
 *   IntNFCTearDwnAndReset 206|1 → byte25 bit6，_UB(207) byte25 bit7
 * 只有 flags 标记为更新的信号才置对应 UB 位，其余 UB 保持 0。
 */
export function encodePkcmSp1Frame(
  pollingControl: number,
  pollingTargeted: number,
  tearDownAndReset: number,
  flags: PkcmSp1UpdateFlags = {},
): string {
  const control = Number.isFinite(pollingControl) ? Math.max(0, Math.min(7, Math.trunc(pollingControl))) : 0;
  const targeted = Number.isFinite(pollingTargeted)
    ? Math.max(0, Math.min(7, Math.trunc(pollingTargeted)))
    : 0;
  const tearDown = tearDownAndReset ? 1 : 0;
  const bytes = new Uint8Array(64);
  bytes.fill(0xff, 0, 10);
  bytes[11] = targeted & 0x07;
  bytes[14] = ((control & 0x07) << 1) | (flags.pollingControl ? 0x10 : 0);
  if (flags.pollingTargeted) bytes[15] |= 0x80;
  bytes[25] = (tearDown ? 0x40 : 0x00) | (flags.tearDown ? 0x80 : 0);
  return formatFrameBytes(bytes);
}

/** CAN 2 SHAKA：0x70 (112) EVC_PKCM_PR1_SK_20ms（PKCM 发出，20 ms 周期） */
export const WDCM_PKCM_PR1_ID = '0x70';
export const WDCM_PKCM_PR1_INTERVAL_MS = 20;

/** VAL_ 112 PaaKSystemStatus 枚举 */
export const PAAK_SYSTEM_STATUS_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'Unknown' },
  { value: 1, label: 'Unpaired' },
  { value: 2, label: 'Pairing' },
  { value: 3, label: 'Paired' },
  { value: 4, label: 'Standby' },
  { value: 5, label: 'Blocked' },
  { value: 6, label: 'Secure' },
];

/**
 * 构造 0x70 EVC_PKCM_PR1_SK_20ms 的 64 字节 CAN FD 数据：
 *   PaaKSystemStatus 54|3 → byte6 bit6..4；CCCVehicleIdentifier（Intel 56|64）填 0。
 */
export function encodePkcmPr1Frame(paakStatus: number, db?: DbcDatabase | null): string {
  const status = Number.isFinite(paakStatus) ? Math.max(0, Math.min(7, Math.trunc(paakStatus))) : 0;
  const bytes = new Uint8Array(64);
  bytes[6] = (status & 0x07) << 4;
  applyUpdateBits(db, 0x70, bytes, ['PaaKSystemStatus', 'CCCVehicleIdentifier']);
  return formatFrameBytes(bytes);
}
