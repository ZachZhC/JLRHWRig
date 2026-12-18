/**
 * XL2 通道配置（每个测试页面用 XL2 的哪一路）
 *
 * 本台架 XL2 四个物理口的分工（实测枚举）：
 *   CH1 / CH2 = CAN FD（端口 0/1）
 *   CH3 / CH4 = LIN   （端口 2/3）
 *
 * 映射保存在 localStorage（key: hmi.xl2-channels.v1），只存 XL2 的 CH 编号（端口号）。
 * 真正打开通道时用 /api/v1/devices 里当前 XL2 的 UID 拼成物理选择器：
 *   <UID>/<端口>，例如 420E2E51E234/2 = CH3。
 * 换一台 XL2 或换 USB 口后配置仍然按 CH 编号对上，不需要改这里。
 */
export type Xl2TargetPage = 'window' | 'swm' | 'sws' | 'cwcm' | 'wdcm';
/** WDCM 测试需要同时接两路 CAN，第二路用独立的 key（wdcm2） */
export type Xl2TargetKey = Xl2TargetPage | 'wdcm2';
export type Xl2Bus = 'can' | 'lin';

export interface Xl2ChannelInfo {
  /** 物理端口号（0 起） */
  port: number;
  /** 面板上显示的 CH 编号（1 起） */
  number: number;
  bus: Xl2Bus;
  busLabel: string;
}

export const XL2_CHANNELS: Xl2ChannelInfo[] = [
  { port: 0, number: 1, bus: 'can', busLabel: 'CAN FD' },
  { port: 1, number: 2, bus: 'can', busLabel: 'CAN FD' },
  { port: 2, number: 3, bus: 'lin', busLabel: 'LIN' },
  { port: 3, number: 4, bus: 'lin', busLabel: 'LIN' },
];

export interface Xl2TargetInfo {
  key: Xl2TargetKey;
  label: string;
  bus: Xl2Bus;
}

/** Config 弹窗里按页面顺序列出的 XL2 目标（WDCM 占两路 CAN） */
export const XL2_TARGETS: Xl2TargetInfo[] = [
  { key: 'window', label: 'Windows Testing', bus: 'lin' },
  { key: 'swm', label: 'SWM Testing', bus: 'can' },
  { key: 'sws', label: 'SWS Testing', bus: 'can' },
  { key: 'cwcm', label: 'CWCM Testing', bus: 'lin' },
  { key: 'wdcm', label: 'WDCM Testing · CAN 1', bus: 'can' },
  { key: 'wdcm2', label: 'WDCM Testing · CAN 2', bus: 'can' },
];

export type Xl2ChannelMap = Record<Xl2TargetKey, number>;

const STORAGE_KEY = 'hmi.xl2-channels.v1';

/** 默认：Windows→CH4，CWCM→CH3，SWM→CH2，SWS→CH1，WDCM 两路 CAN 用 CH1+CH2 */
export const DEFAULT_XL2_CHANNELS: Xl2ChannelMap = {
  window: 3,
  swm: 1,
  sws: 0,
  cwcm: 2,
  wdcm: 0,
  wdcm2: 1,
};

export interface Xl2Device {
  uid: string;
  serial: string;
  firmware: string;
  product: string;
}

export interface ChannelConfigSnapshot {
  map: Xl2ChannelMap;
  device: Xl2Device | null;
  deviceError: string;
  loading: boolean;
  _rev: number;
}

export interface Xl2ResolvedChannel {
  key: Xl2TargetKey;
  port: number;
  /** 可直接传给 BMCLI /channels、/messages 的物理选择器 */
  selector: string;
  /** 界面显示用，如 `XL2 CH3 (LIN)` */
  label: string;
}

function channelInfo(port: number): Xl2ChannelInfo | undefined {
  return XL2_CHANNELS.find((c) => c.port === port);
}

function targetInfo(key: Xl2TargetKey): Xl2TargetInfo | undefined {
  return XL2_TARGETS.find((t) => t.key === key);
}

/** 校验并补齐映射：某页存的通道与页面总线类型不符时回退默认值 */
function sanitizeMap(raw: unknown): Xl2ChannelMap {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const next = { ...DEFAULT_XL2_CHANNELS };
  for (const target of XL2_TARGETS) {
    const value = src[target.key];
    if (typeof value === 'number' && Number.isInteger(value)) {
      const ch = channelInfo(value);
      if (ch && ch.bus === target.bus) next[target.key] = value;
    }
  }
  return next;
}

function loadMap(): Xl2ChannelMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeMap(JSON.parse(raw)) : { ...DEFAULT_XL2_CHANNELS };
  } catch {
    return { ...DEFAULT_XL2_CHANNELS };
  }
}

type Json = any;

async function api(path: string): Promise<Json> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('/api/v1' + path, {
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.status === 'error') {
      throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
    }
    return body;
  } finally {
    window.clearTimeout(timeout);
  }
}

class ChannelConfigStore {
  private snapshot: ChannelConfigSnapshot = {
    map: loadMap(),
    device: null,
    deviceError: '',
    loading: false,
    _rev: 0,
  };
  private listeners = new Set<() => void>();
  private rev = 0;
  private inflight: Promise<void> | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private notify(patch: Partial<ChannelConfigSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, _rev: ++this.rev };
    this.listeners.forEach((listener) => listener());
  }

  /** 应用启动时调一次，拿到当前 XL2 的 UID */
  init() {
    if (this.snapshot.device || this.inflight) return;
    void this.refreshDevice();
  }

  /** 连接前确保已经查过一次设备；没连着 XL2 时会重新查 */
  async ensureDevice(): Promise<void> {
    if (this.snapshot.device) return;
    if (this.inflight) {
      await this.inflight;
      return;
    }
    await this.refreshDevice();
  }

  async refreshDevice(): Promise<void> {
    if (this.inflight) return this.inflight;
    this.notify({ loading: true });
    const task = (async () => {
      try {
        const body = await api('/devices');
        const list: Json[] = Array.isArray(body?.devices) ? body.devices : [];
        const raw = list.find(
          (d) =>
            d &&
            d.uid &&
            (String(d.name || '').toUpperCase().includes('XL2') || Number(d.channel_count) >= 4),
        );
        if (!raw) {
          this.notify({
            device: null,
            deviceError: 'XL2 not detected — check the USB connection',
            loading: false,
          });
          return;
        }
        this.notify({
          device: {
            uid: String(raw.uid),
            serial: String(raw.serial ?? ''),
            firmware: String(raw.firmware ?? ''),
            product:
              String(raw.name ?? 'BM-USB-XL2')
                .replace(/\(.*$/, '')
                .trim() || 'BM-USB-XL2',
          },
          deviceError: '',
          loading: false,
        });
      } catch (error) {
        this.notify({
          device: null,
          deviceError: `BMCLI is not reachable — ${error instanceof Error ? error.message : String(error)}`,
          loading: false,
        });
      } finally {
        this.inflight = null;
      }
    })();
    this.inflight = task;
    await task;
  }

  /** 保存映射；不合法/总线类型不符的项会被忽略并回退默认 */
  save(map: Xl2ChannelMap) {
    const next = sanitizeMap(map);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* 写不进 localStorage 时至少本次会话生效 */
    }
    this.notify({ map: next });
  }

  /** 把页面配置解析成物理选择器；XL2 不在时返回 null */
  resolve(key: Xl2TargetKey): Xl2ResolvedChannel | null {
    const device = this.snapshot.device;
    if (!device) return null;
    const target = targetInfo(key);
    const port = this.snapshot.map[key];
    const ch = channelInfo(port);
    if (!target || !ch || ch.bus !== target.bus) return null;
    return {
      key,
      port,
      selector: `${device.uid}/${port}`,
      label: `XL2 CH${ch.number} (${ch.busLabel})`,
    };
  }
}

export const channelConfig = new ChannelConfigStore();
