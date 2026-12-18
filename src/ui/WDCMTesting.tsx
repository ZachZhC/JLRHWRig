/**
 * WDCM Testing —— 无线充电模块
 * 实物图为透视校正后的正俯视图（src/assets/wdcm.png，1362×697）。
 *
 * 真实信号驱动（尚未收到帧 / 未连接时显示 —，不做模拟）：
 *   CAN 1 / BO（Classic CAN 500K）：0x1A4 WDCM_PR_GW_1
 *     NFC Detected ← LPCDDeviceDetected / AnalogSensingResult(NFC Card) / NfcDiscoveryDeviceCount
 *     FOD Detected ← WDCFault == Foreign Object
 *     Charging 面板 ← AnalogSensingResult / DeviceChargeLevel / WDCFault
 *   CAN 2 / SHAKA（CAN FD 500K/2M）：0x123 EVC_WDCM_SP1_SH、0x70 EVC_PKCM_PR1_SK_20ms
 *     Phone As Key 面板 ← PaaKSystemStatus / IntContlessDevDetails / NFCPollingControlAck
 *
 * NFC/FOD 动画仍由上述布尔状态驱动；选中时卡片/硬币落到线圈上并配循环扩散涟漪。
 *
 * 页面底部有两路独立的 CAN 链路 / Trace（wdcm = CAN 1，wdcm2 = CAN 2），
 * 可在顶栏 Config 分别选 XL2 通道，支持同时连接。
 *
 * 舞台右侧测试控制：
 *   TEST（滑动开关）：ON 时自动连接两路 CAN（wdcm / wdcm2）并每 500 ms 发 NM（0x59E）；OFF 时自动断开两路
 *   Configuration Area：
 *     PowerMode → 按 VAL_ 180 选值，CAN 1 每 40 ms 发 0xB4 EVC_BCMA_PR06_BO_40
 *     KeyScanImminent → 按 VAL_ 1019 选值，CAN 1 每 1000 ms 发 0x3FB Virtual_RFA_PR_GW_1
 *     SOTAPrepRequest → 按 VAL_ 160 选值，CAN 2 每 40 ms 发 0x0A0 EVC_BCMA_PR1_SK_40ms（CAN FD 64 字节）
 *     PKCM SIM（默认 OFF）→ 开启后：0x121 EVC_PKCM_SP1_SK 仅 OnChange 发送（变化时连发 3 帧、只置更新信号 UB），
 *                            0x70 EVC_PKCM_PR1_SK_20ms 每 20 ms 周期发送（PaaKSystemStatus）；
 *                            关闭时两帧都不发送，保持“无 PKCM”的台架行为
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import wdcmImg from '../assets/wdcm.png';
import coinImg from '../assets/uk-one-pound.png';
import { getCanLink, postCanFrame, type CanFrame } from '../domain/canLink';
import { getDbcStore } from '../domain/dbcStore';
import {
  EMPTY_WDCM_BO,
  EMPTY_WDCM_SHAKA,
  EMPTY_WDCM_SNAPSHOT,
  KEY_SCAN_IMMINENT_OPTIONS,
  LIMITED_POWER_MODE_OPTIONS,
  NFC_POLLING_OPTIONS,
  NFC_TEAR_DOWN_OPTIONS,
  PAAK_SYSTEM_STATUS_OPTIONS,
  POWER_MODE_OPTIONS,
  SOTA_PREP_OPTIONS,
  WDCM_BO_FRAME_ID,
  WDCM_KEY_SCAN_ID,
  WDCM_KEY_SCAN_INTERVAL_MS,
  WDCM_NM_DATA,
  WDCM_NM_ID,
  WDCM_NM_INTERVAL_MS,
  WDCM_PAK_FRAME_ID,
  WDCM_PKCM_PR1_ID,
  WDCM_PKCM_PR1_INTERVAL_MS,
  WDCM_PKCM_SP1_BURST_COUNT,
  WDCM_PKCM_SP1_BURST_INTERVAL_MS,
  WDCM_PKCM_SP1_ID,
  WDCM_POWER_MODE_ID,
  WDCM_POWER_MODE_INTERVAL_MS,
  WDCM_SOTA_PREP_ID,
  WDCM_SOTA_PREP_INTERVAL_MS,
  WDCM_SP_FRAME_ID,
  decodeWdcmBoFrame,
  decodeWdcmShakaFrame,
  encodeKeyScanImminentFrame,
  encodePkcmPr1Frame,
  encodePkcmSp1Frame,
  encodeSotaPrepFrame,
  encodeWdcmPowerModeFrame,
  type WdcmAnalogSensing,
  type WdcmChargeLevel,
  type WdcmDeviceLink,
  type WdcmFault,
  type WdcmNfcPollingAck,
  type WdcmPaakStatus,
  type WdcmSnapshot,
} from '../domain/wdcm';
import { CanTrace } from './CanTrace';

const ACCENT = '#2fd5c3';

/**
 * 线圈圆盘（NFC 感应区）在实物图上的位置，相对原图百分比。
 * 中心 = 沿上下左右走查暗槽取中点，直径 = 左右暗槽间距 532px / 图宽 1362px。
 */
const COIL = { left: 41.5, top: 58.8, width: 39.06 };

const boLink = getCanLink('wdcm');
const shakaLink = getCanLink('wdcm2');
const boDbc = getDbcStore('wdcm');
const shakaDbc = getDbcStore('wdcm2');

const ANALOG_TEXT: Record<WdcmAnalogSensing, string> = {
  none: 'NO DEVICE',
  nfc: 'NFC CARD',
  phone: 'PHONE',
  unknown: 'UNKNOWN',
};
const ANALOG_CLASS: Record<WdcmAnalogSensing, string> = {
  none: '',
  nfc: 'is-ok',
  phone: 'is-ok',
  unknown: 'is-warn',
};

const CHARGE_TEXT: Record<WdcmChargeLevel, string> = {
  not_charging: 'NOT CHARGING',
  charging: 'CHARGING',
  fully_charged: 'FULLY CHARGED',
  undefined: 'UNDEFINED',
};
const CHARGE_CLASS: Record<WdcmChargeLevel, string> = {
  not_charging: '',
  charging: 'is-ok',
  fully_charged: 'is-ok',
  undefined: 'is-warn',
};

const FAULT_TEXT: Record<WdcmFault, string> = {
  no_fault: 'NO FAULT',
  high_temp: 'HIGH TEMP',
  foreign_object: 'FOREIGN OBJECT',
  undefined: 'UNDEFINED',
};
const FAULT_CLASS: Record<WdcmFault, string> = {
  no_fault: '',
  high_temp: 'is-warn',
  foreign_object: 'is-fail',
  undefined: 'is-warn',
};

const LINK_TEXT: Record<WdcmDeviceLink, string> = {
  none: 'NO DEVICE',
  connected: 'CONNECTED',
  resetting: 'RESETTING',
};
const LINK_CLASS: Record<WdcmDeviceLink, string> = {
  none: '',
  connected: 'is-ok',
  resetting: 'is-fail',
};

const POLLING_TEXT: Record<WdcmNfcPollingAck, string> = {
  off: 'POLLING OFF',
  lpcd: 'POLLING LPCD',
  pairing: 'PAIRING',
  authorisation: 'AUTHORISATION',
  transport: 'TRANSPORT AUTH',
};
const POLLING_CLASS: Record<WdcmNfcPollingAck, string> = {
  off: '',
  lpcd: 'is-ok',
  pairing: 'is-ok',
  authorisation: 'is-ok',
  transport: 'is-ok',
};

const PAAK_TEXT: Record<WdcmPaakStatus, string> = {
  unknown: 'UNKNOWN',
  unpaired: 'UNPAIRED',
  pairing: 'PAIRING',
  paired: 'PAIRED',
  standby: 'STANDBY',
  blocked: 'BLOCKED',
  secure: 'SECURE',
};
const PAAK_CLASS: Record<WdcmPaakStatus, string> = {
  unknown: 'is-warn',
  unpaired: '',
  pairing: 'is-warn',
  paired: 'is-ok',
  standby: 'is-warn',
  blocked: 'is-fail',
  secure: 'is-ok',
};

function detectText(v: boolean | null): string {
  if (v === null) return '—';
  return v ? 'DETECTED' : 'IDLE';
}

/**
 * 周期发一帧：上一拍完成后才排下一拍，避免慢响应时请求堆叠；返回停止函数。
 */
function startPeriodicTx(selector: string, id: string, data: string, intervalMs: number): () => void {
  let stopped = false;
  let timer: number | null = null;
  const tick = () => {
    void postCanFrame(selector, id, data).finally(() => {
      if (!stopped) timer = window.setTimeout(tick, intervalMs);
    });
  };
  tick();
  return () => {
    stopped = true;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };
}

/** OnChange 帧突发发送：连续发 count 帧（间隔 intervalMs）后自动停止；返回取消函数 */
function startBurstTx(
  selector: string,
  id: string,
  data: string,
  count: number,
  intervalMs: number,
): () => void {
  let stopped = false;
  let timer: number | null = null;
  let sent = 0;
  const tick = () => {
    if (stopped) return;
    void postCanFrame(selector, id, data).finally(() => {
      if (stopped) return;
      sent += 1;
      if (sent >= count) return;
      timer = window.setTimeout(tick, intervalMs);
    });
  };
  tick();
  return () => {
    stopped = true;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };
}

interface ConfigSelectProps {
  title: string;
  label: string;
  options: ReadonlyArray<{ value: number; label: string }>;
  value: number;
  onChange: (value: number) => void;
}

/** Configuration Area 单格：两列排布，值仍用下拉框选择 */
function ConfigSelect({ title, label, options, value, onChange }: ConfigSelectProps) {
  return (
    <label className="wdcm-config-item" title={title}>
      <span className="wdcm-config-label">{label}</span>
      <select
        className="wdcm-config-select"
        value={String(value)}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.value} · {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

interface SlideSwitchProps {
  on: boolean;
  onChange: (on: boolean) => void;
  title?: string;
}

/** 滑动开关：左 OFF / 右 ON，滑到右侧变红表示已开启 */
function SlideSwitch({ on, onChange, title }: SlideSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`wdcm-slide-switch ${on ? 'is-on' : ''}`}
      onClick={() => onChange(!on)}
      title={title}
    >
      <span className="wdcm-slide-knob" />
      <span className="wdcm-slide-opt wdcm-slide-off">OFF</span>
      <span className="wdcm-slide-opt wdcm-slide-on">ON</span>
    </button>
  );
}

export function WDCMTesting() {
  const boStatus = useSyncExternalStore(boLink.subscribe, () => boLink.getSnapshot().status);
  const shakaStatus = useSyncExternalStore(shakaLink.subscribe, () => shakaLink.getSnapshot().status);
  const boDb = useSyncExternalStore(boDbc.subscribe, () => boDbc.getSnapshot().data);
  const shakaDb = useSyncExternalStore(shakaDbc.subscribe, () => shakaDbc.getSnapshot().data);

  const [snap, setSnap] = useState<WdcmSnapshot>(EMPTY_WDCM_SNAPSHOT);
  const snapRef = useRef<WdcmSnapshot>(EMPTY_WDCM_SNAPSHOT);
  const rafRef = useRef<number | null>(null);
  const [testOn, setTestOn] = useState(false);
  const [powerMode, setPowerMode] = useState(POWER_MODE_OPTIONS[0].value);
  const [limitedPowerMode, setLimitedPowerMode] = useState(LIMITED_POWER_MODE_OPTIONS[0].value);
  const [keyScanImminent, setKeyScanImminent] = useState(KEY_SCAN_IMMINENT_OPTIONS[0].value);
  const [sotaPrepRequest, setSotaPrepRequest] = useState(SOTA_PREP_OPTIONS[0].value);
  // PKCM SIM 默认关闭：不发 0x121 / 0x70，保持无 PKCM 的默认 NFC 行为
  const [pkcmSimOn, setPkcmSimOn] = useState(false);
  // 默认轮询值为 1 · Polling LPCD（贴近车辆正常状态）
  const [nfcPollingControl, setNfcPollingControl] = useState(1);
  const [nfcPollingTargeted, setNfcPollingTargeted] = useState(1);
  const [nfcTearDown, setNfcTearDown] = useState(NFC_TEAR_DOWN_OPTIONS[0].value);
  const [paakSystemStatus, setPaakSystemStatus] = useState(PAAK_SYSTEM_STATUS_OPTIONS[0].value);
  const pkcmSp1LastRef = useRef<{
    control: number;
    targeted: number;
    tearDown: number;
  } | null>(null);

  const scheduleRender = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setSnap(snapRef.current);
    });
  }, []);

  useEffect(() => {
    boDbc.init();
    shakaDbc.init();
  }, []);

  useEffect(
    () => () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    },
    [],
  );

  // CAN 1 / BO：0x1A4 逐帧解码；断开瞬间清空，未上报显示 —
  useEffect(() => {
    if (boStatus !== 'open') {
      if (snapRef.current.bo !== EMPTY_WDCM_BO) {
        snapRef.current = { ...snapRef.current, bo: EMPTY_WDCM_BO };
        setSnap(snapRef.current);
      }
      return;
    }
    if (!boDb) return;

    const apply = (data: string) => {
      const prev = snapRef.current;
      const bo = decodeWdcmBoFrame(boDb, data, prev.bo);
      if (bo === prev.bo) return;
      snapRef.current = { ...prev, bo };
      scheduleRender();
    };
    const off = boLink.subscribeFrames((f) => {
      if (f.dir !== 'rx' || f.id !== WDCM_BO_FRAME_ID) return;
      apply(f.data);
    });

    // DBC 晚于连接就绪时，补解 Trace 缓冲里已收到的 0x1A4（由旧到新）
    if (!snapRef.current.bo.reported) {
      const frames = boLink.getSnapshot().frames;
      for (let i = frames.length - 1; i >= 0; i -= 1) {
        const f = frames[i];
        if (f.dir === 'rx' && f.id === WDCM_BO_FRAME_ID) apply(f.data);
      }
    }
    return off;
  }, [boStatus, boDb, scheduleRender]);

  // CAN 2 / SHAKA：0x123（WDCM）与 0x70（PKCM）逐帧解码
  useEffect(() => {
    if (shakaStatus !== 'open') {
      if (snapRef.current.shaka !== EMPTY_WDCM_SHAKA) {
        snapRef.current = { ...snapRef.current, shaka: EMPTY_WDCM_SHAKA };
        setSnap(snapRef.current);
      }
      return;
    }
    if (!shakaDb) return;

    const apply = (f: CanFrame) => {
      const prev = snapRef.current;
      const shaka = decodeWdcmShakaFrame(shakaDb, f.id, f.data, prev.shaka);
      if (shaka === prev.shaka) return;
      snapRef.current = { ...prev, shaka };
      scheduleRender();
    };
    const off = shakaLink.subscribeFrames((f) => {
      if (f.dir !== 'rx' || (f.id !== WDCM_SP_FRAME_ID && f.id !== WDCM_PAK_FRAME_ID)) return;
      apply(f);
    });

    if (!snapRef.current.shaka.spReported || !snapRef.current.shaka.paakReported) {
      const frames = shakaLink.getSnapshot().frames;
      for (let i = frames.length - 1; i >= 0; i -= 1) {
        const f = frames[i];
        if (f.dir === 'rx' && (f.id === WDCM_SP_FRAME_ID || f.id === WDCM_PAK_FRAME_ID)) apply(f);
      }
    }
    return off;
  }, [shakaStatus, shakaDb, scheduleRender]);

  const handleTestToggle = useCallback((next: boolean) => {
    setTestOn(next);
    if (next) {
      void boLink.connect();
      void shakaLink.connect();
    } else {
      void boLink.disconnect();
      void shakaLink.disconnect();
    }
  }, []);

  // TEST ON：两路已连接的 CAN 上每 500 ms 发 NM（BO = GWM NM 0x59E，SHAKA = BCMA NM 0x59E）
  useEffect(() => {
    if (!testOn) return;
    const stops: Array<() => void> = [];
    if (boStatus === 'open') {
      const target = boLink.getSnapshot().target;
      if (target) stops.push(startPeriodicTx(target, WDCM_NM_ID, WDCM_NM_DATA, WDCM_NM_INTERVAL_MS));
    }
    if (shakaStatus === 'open') {
      const target = shakaLink.getSnapshot().target;
      if (target) stops.push(startPeriodicTx(target, WDCM_NM_ID, WDCM_NM_DATA, WDCM_NM_INTERVAL_MS));
    }
    return () => stops.forEach((stop) => stop());
  }, [testOn, boStatus, shakaStatus]);

  // PowerMode / LimitedPowerMode：CAN 1 连接期间按 40 ms 周期发 0xB4 EVC_BCMA_PR06_BO_40
  useEffect(() => {
    if (boStatus !== 'open') return;
    const target = boLink.getSnapshot().target;
    if (!target) return;
    return startPeriodicTx(
      target,
      WDCM_POWER_MODE_ID,
      encodeWdcmPowerModeFrame(powerMode, limitedPowerMode, boDb),
      WDCM_POWER_MODE_INTERVAL_MS,
    );
  }, [boStatus, powerMode, limitedPowerMode, boDb]);

  // KeyScanImminent：CAN 1 连接期间按 1000 ms 周期发 0x3FB Virtual_RFA_PR_GW_1
  useEffect(() => {
    if (boStatus !== 'open') return;
    const target = boLink.getSnapshot().target;
    if (!target) return;
    return startPeriodicTx(
      target,
      WDCM_KEY_SCAN_ID,
      encodeKeyScanImminentFrame(keyScanImminent, boDb),
      WDCM_KEY_SCAN_INTERVAL_MS,
    );
  }, [boStatus, keyScanImminent, boDb]);

  // SOTAPrepRequest：CAN 2 连接期间按 40 ms 周期发 0x0A0 EVC_BCMA_PR1_SK_40ms（CAN FD 64 字节）
  useEffect(() => {
    if (shakaStatus !== 'open') return;
    const target = shakaLink.getSnapshot().target;
    if (!target) return;
    return startPeriodicTx(
      target,
      WDCM_SOTA_PREP_ID,
      encodeSotaPrepFrame(sotaPrepRequest, shakaDb),
      WDCM_SOTA_PREP_INTERVAL_MS,
    );
  }, [shakaStatus, sotaPrepRequest, shakaDb]);

  // PKCM SIM 0x121：OnChange 事件帧，仅在 PKCM SIM 开启且值变化时连发几帧，只置更新信号对应 UB
  useEffect(() => {
    if (!pkcmSimOn || shakaStatus !== 'open') {
      pkcmSp1LastRef.current = null;
      return;
    }
    const target = shakaLink.getSnapshot().target;
    if (!target) return;
    const last = pkcmSp1LastRef.current;
    const flags =
      last === null
        ? { pollingControl: true, pollingTargeted: true, tearDown: nfcTearDown === 1 }
        : {
            pollingControl: last.control !== nfcPollingControl,
            pollingTargeted: last.targeted !== nfcPollingTargeted,
            tearDown: last.tearDown !== nfcTearDown,
          };
    if (!flags.pollingControl && !flags.pollingTargeted && !flags.tearDown) return;
    pkcmSp1LastRef.current = {
      control: nfcPollingControl,
      targeted: nfcPollingTargeted,
      tearDown: nfcTearDown,
    };
    return startBurstTx(
      target,
      WDCM_PKCM_SP1_ID,
      encodePkcmSp1Frame(nfcPollingControl, nfcPollingTargeted, nfcTearDown, flags),
      WDCM_PKCM_SP1_BURST_COUNT,
      WDCM_PKCM_SP1_BURST_INTERVAL_MS,
    );
  }, [pkcmSimOn, shakaStatus, nfcPollingControl, nfcPollingTargeted, nfcTearDown]);

  // PKCM SIM 0x70：开启后 CAN 2 连接期间按 20 ms 周期发 EVC_PKCM_PR1_SK_20ms（关闭时不发）
  useEffect(() => {
    if (!pkcmSimOn || shakaStatus !== 'open') return;
    const target = shakaLink.getSnapshot().target;
    if (!target) return;
    return startPeriodicTx(
      target,
      WDCM_PKCM_PR1_ID,
      encodePkcmPr1Frame(paakSystemStatus, shakaDb),
      WDCM_PKCM_PR1_INTERVAL_MS,
    );
  }, [pkcmSimOn, shakaStatus, paakSystemStatus, shakaDb]);

  const bo = boStatus === 'open' ? snap.bo : EMPTY_WDCM_BO;
  const shaka = shakaStatus === 'open' ? snap.shaka : EMPTY_WDCM_SHAKA;

  const nfcKnown = bo.analog !== null || bo.lpcdDetected !== null || bo.nfcCount !== null;
  const nfcDetected =
    bo.reported && nfcKnown
      ? bo.lpcdDetected === true || bo.analog === 'nfc' || (bo.nfcCount ?? 0) > 0
      : null;
  const fodDetected = bo.reported && bo.fault !== null ? bo.fault === 'foreign_object' : null;
  const nfcOn = nfcDetected === true;
  const fodOn = fodDetected === true;

  return (
    <div className="swm-page">
      {/* ===== 上半：实物图片舞台 ===== */}
      <section className="swm-stage wdcm-stage" aria-label="WDCM wireless charging module view">
        {/* 右侧：TEST 开关 + Configuration Area（PowerMode / KeyScanImminent / SOTAPrepRequest） */}
        <div className="wdcm-side">
          <div className="wdcm-ctrl-field wdcm-test-field">
            <span className="wdcm-ctrl-label">TEST</span>
            <SlideSwitch
              on={testOn}
              onChange={handleTestToggle}
              title="ON: 自动连接 CAN 1 / CAN 2 并每 500 ms 发送 NM (0x59E)；OFF: 自动断开两路 CAN"
            />
          </div>
          <aside className="wdcm-config" aria-label="Configuration Area">
            <div className="wdcm-config-title">Configuration Area</div>
            <div className="wdcm-config-grid">
              <ConfigSelect
                label="PowerMode"
                title="CAN 1 · 0xB4 EVC_BCMA_PR06_BO_40 · PowerMode · 每 40 ms 发送"
                options={POWER_MODE_OPTIONS}
                value={powerMode}
                onChange={setPowerMode}
              />
              <ConfigSelect
                label="LimitedPowerMode"
                title="CAN 1 · 0xB4 EVC_BCMA_PR06_BO_40 · LimitedPowerMode（0 False / 1 True）· 随 PowerMode 每 40 ms 发送"
                options={LIMITED_POWER_MODE_OPTIONS}
                value={limitedPowerMode}
                onChange={setLimitedPowerMode}
              />
              <ConfigSelect
                label="KeyScanImminent"
                title="CAN 1 · 0x3FB Virtual_RFA_PR_GW_1 · KeyScanImminent · 每 1000 ms 发送"
                options={KEY_SCAN_IMMINENT_OPTIONS}
                value={keyScanImminent}
                onChange={setKeyScanImminent}
              />
              <ConfigSelect
                label="SOTAPrepRequest"
                title="CAN 2 · 0x0A0 EVC_BCMA_PR1_SK_40ms（CAN FD 64 字节）· SOTAPrepRequest · 每 40 ms 发送"
                options={SOTA_PREP_OPTIONS}
                value={sotaPrepRequest}
                onChange={setSotaPrepRequest}
              />
            </div>
            <div
              className="wdcm-config-group wdcm-pkcm-group"
              title="PKCM 仿真总开关（默认 OFF）：OFF 时不发 0x121/0x70；ON 时 0x121 仅值变化时连发 3 帧，0x70 每 20 ms 发送"
            >
              <span>PKCM SIM · SHAKA</span>
              <SlideSwitch
                on={pkcmSimOn}
                onChange={setPkcmSimOn}
                title={
                  pkcmSimOn
                    ? 'ON: 发送 PKCM 仿真帧（0x121 OnChange / 0x70 20 ms）'
                    : 'OFF: 不发送 0x121 / 0x70'
                }
              />
            </div>
            <div className="wdcm-config-grid">
              <ConfigSelect
                label="NFCPollingControl"
                title="CAN 2 · 0x121 EVC_PKCM_SP1_SK · NFCPollingControl（默认 Polling LPCD；值变化时连发 3 帧并置 NFCPollingControl_UB）"
                options={NFC_POLLING_OPTIONS}
                value={nfcPollingControl}
                onChange={setNfcPollingControl}
              />
              <ConfigSelect
                label="NFCPollingTargeted"
                title="CAN 2 · 0x121 EVC_PKCM_SP1_SK · NFCPollingControlTargeted（默认 Polling LPCD；值变化时连发 3 帧并置组有效位 NFCPollingTargetedGp_UB；UID 全 FF、UIDLength=0）"
                options={NFC_POLLING_OPTIONS}
                value={nfcPollingTargeted}
                onChange={setNfcPollingTargeted}
              />
              <ConfigSelect
                label="IntNFCTearDwnReset"
                title="CAN 2 · 0x121 EVC_PKCM_SP1_SK · IntNFCTearDwnAndReset（仅选择 Teardown and reset 时置 1 + UB=1；空闲不发送）"
                options={NFC_TEAR_DOWN_OPTIONS}
                value={nfcTearDown}
                onChange={setNfcTearDown}
              />
              <ConfigSelect
                label="PaaKSystemStatus"
                title="CAN 2 · 0x70 EVC_PKCM_PR1_SK_20ms · PaaKSystemStatus（PKCM SIM 开启后每 20 ms 发送；页面 PHONE AS KEY · Status 显示此值）"
                options={PAAK_SYSTEM_STATUS_OPTIONS}
                value={paakSystemStatus}
                onChange={setPaakSystemStatus}
              />
            </div>
          </aside>
        </div>
        <div className="wdcm-head">
          <span className="wdcm-module-name">WDCM - Wireless Charging Module</span>
          <div
            className={`wdcm-enable ${nfcOn ? 'is-on' : ''}`}
            title="BO 0x1A4 · LPCDDeviceDetected / AnalogSensingResult=NFC Card / NfcDiscoveryDeviceCount"
          >
            <span className="wdcm-enable-dot" />
            <span className="wdcm-enable-label">NFC</span>
            <strong className="wdcm-enable-state">{detectText(nfcDetected)}</strong>
          </div>
          <div
            className={`wdcm-enable wdcm-fod-enable ${fodOn ? 'is-on' : ''}`}
            title="BO 0x1A4 · WDCFault = Foreign Object"
          >
            <span className="wdcm-enable-dot" />
            <span className="wdcm-enable-label">FOD</span>
            <strong className="wdcm-enable-state">{detectText(fodDetected)}</strong>
          </div>
        </div>

        <div className="wdcm-img-wrap">
          <img className="wdcm-img" src={wdcmImg} alt="WDCM wireless charging module" />
          <div className="swm-overlay">
            <div
              className={`wdcm-coil ${nfcOn ? 'is-on' : ''} ${fodOn ? 'is-fod' : ''}`}
              style={{
                left: `${COIL.left}%`,
                top: `${COIL.top}%`,
                width: `${COIL.width}%`,
              }}
              aria-hidden={!nfcOn && !fodOn}
            >
              <span className="nfc-halo" />
              <span className="nfc-ripple" />
              <span className="nfc-ripple nfc-ripple-2" />
              <span className="nfc-ripple nfc-ripple-3" />
              <div className="nfc-card">
                <span className="nfc-chip" />
                <svg className="nfc-waves" viewBox="0 0 32 32" aria-hidden="true">
                  <path d="M8 10v12" />
                  <path d="M13.5 11a8 8 0 0 1 0 10" />
                  <path d="M18 8a13 13 0 0 1 0 16" />
                  <path d="M22.5 5a18 18 0 0 1 0 22" />
                </svg>
              </div>
              <span className="nfc-flag">NFC detected</span>
              {/* FOD 图层：金属异物 + 琥珀告警涟漪，DOM 在卡片之后，同开时压在手机上 */}
              <span className="fod-halo" />
              <span className="fod-ripple" />
              <span className="fod-ripple fod-ripple-2" />
              <span className="fod-ripple fod-ripple-3" />
              <div className="fod-object">
                <img className="fod-coin-img" src={coinImg} alt="" aria-hidden="true" />
              </div>
              <span className="fod-flag">Foreign object · FOD</span>
            </div>
          </div>
        </div>
      </section>

      {/* ===== 下半：真实解码状态监控 ===== */}
      <section
        className="swm-monitors"
        aria-label="WDCM live signal status"
        style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}
      >
        <div className="monitor" style={{ ['--accent' as any]: ACCENT }}>
          <div className="monitor-head">
            <span className="monitor-dot" />
            <span className="monitor-title">Charging</span>
          </div>
          <div className="monitor-body">
            <div className="wdcm-status-list">
              <div className="wdcm-status-row">
                <span className="pw-label">Device</span>
                <span
                  className={`wdcm-status-value ${bo.analog ? ANALOG_CLASS[bo.analog] : ''}`}
                  title="BO 0x1A4 · AnalogSensingResult"
                >
                  {bo.analog ? ANALOG_TEXT[bo.analog] : '—'}
                </span>
              </div>
              <div className="wdcm-status-row">
                <span className="pw-label">Charge</span>
                <span
                  className={`wdcm-status-value ${bo.charge ? CHARGE_CLASS[bo.charge] : ''}`}
                  title="BO 0x1A4 · DeviceChargeLevel"
                >
                  {bo.charge ? CHARGE_TEXT[bo.charge] : '—'}
                </span>
              </div>
              <div className="wdcm-status-row">
                <span className="pw-label">Fault</span>
                <span
                  className={`wdcm-status-value ${bo.fault ? FAULT_CLASS[bo.fault] : ''}`}
                  title="BO 0x1A4 · WDCFault"
                >
                  {bo.fault ? FAULT_TEXT[bo.fault] : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="monitor" style={{ ['--accent' as any]: ACCENT }}>
          <div className="monitor-head">
            <span className="monitor-dot" />
            <span className="monitor-title">Phone As Key</span>
          </div>
          <div className="monitor-body">
            <div className="wdcm-status-list">
              <div className="wdcm-status-row">
                <span className="pw-label">Status</span>
                <span
                  className={`wdcm-status-value ${shaka.paakStatus ? PAAK_CLASS[shaka.paakStatus] : ''}`}
                  title="SHAKA 0x70 EVC_PKCM_PR1_SK_20ms · PaaKSystemStatus"
                >
                  {shaka.paakStatus ? PAAK_TEXT[shaka.paakStatus] : '—'}
                </span>
              </div>
              <div className="wdcm-status-row">
                <span className="pw-label">Handshake</span>
                <span
                  className={`wdcm-status-value ${shaka.deviceLink ? LINK_CLASS[shaka.deviceLink] : ''}`}
                  title="SHAKA 0x123 EVC_WDCM_SP1_SH · IntContlessDevDetails"
                >
                  {shaka.deviceLink ? LINK_TEXT[shaka.deviceLink] : '—'}
                </span>
              </div>
              <div className="wdcm-status-row">
                <span className="pw-label">NFC Poll</span>
                <span
                  className={`wdcm-status-value ${shaka.nfcPollingAck ? POLLING_CLASS[shaka.nfcPollingAck] : ''}`}
                  title="SHAKA 0x123 EVC_WDCM_SP1_SH · NFCPollingControlAck"
                >
                  {shaka.nfcPollingAck ? POLLING_TEXT[shaka.nfcPollingAck] : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 两路 CAN 同时接入，各自独立连接 / Trace / DBC */}
      <div className="wdcm-traces">
        <CanTrace page="wdcm" title="CAN 1 Trace" />
        <CanTrace page="wdcm2" title="CAN 2 Trace" />
      </div>
    </div>
  );
}
