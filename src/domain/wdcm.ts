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
 */
import { parseHexBytes, signalValue, type DbcDatabase } from './dbc';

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
