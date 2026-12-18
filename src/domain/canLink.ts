/**
 * BMCLI CAN 链路（只订阅；SWM 页连接期间额外周期发 NM 唤醒帧）
 *
 * 通道由页面按 Config 里的 XL2 配置自行打开：
 *   SWM / SWS / WDCM 各有一份独立的 CanLinkStore，可以各自指定 XL2 的 CAN 通道。
 *   1. 按页面配置解析物理选择器（<UID>/<port>），没开就 POST /channels 打开
 *   2. 订阅 SSE（/messages/stream?from=now）
 *   3. 把原始报文交给 Trace 显示
 *   4. SWM 页连上后每 500 ms 发一帧 AUTOSAR NM（0x5D6，active wakeup）让模块保持唤醒；
 *      Disconnect 时停发，模块数秒后自己休眠
 *
 * 通道租约（引用计数）：如果通道是页面打开的，最后一个用它的页面断开时才 DELETE；
 * 如果通道原本就是 BMCLI/命令行开的（或被别的页面共用），断开时不删。
 */
import { channelConfig, type Xl2TargetKey } from './channelConfig';

const API = '/api/v1';
const MAX_FRAMES = 200;
/** Trace 批量刷新间隔：只影响列表渲染频率，监控面板的解码走 subscribeFrames 实时回调 */
const FLUSH_MS = 200;

/** CAN 总线参数：与 .bmcli 里 steering-can / wdcm-can 的定义一致 */
const CAN_BITRATE = '500K';
const CAN_TERMINATION = '120';

/** SWM 休眠唤醒：M1_CAN_NodeSWM_NM (0x5D6)，CBV=0x10 active wakeup + source node id 0x01 */
const SWM_NM_ID = '0x5D6';
const SWM_NM_DATA = '10 01 00 00 00 00 00 00';
const SWM_NM_INTERVAL_MS = 500;

export interface CanFrame {
  /** 递增序号，仅用于列表 key */
  seq: number;
  /** 本地到达时间（ms） */
  at: number;
  dir: 'rx' | 'tx';
  id: number;
  dlc: number;
  data: string;
  kind: string;
  flags: number;
}

export type CanLinkStatus = 'idle' | 'connecting' | 'open' | 'error';

export type CanLinkPage = Extract<Xl2TargetKey, 'swm' | 'sws' | 'wdcm' | 'wdcm2'>;

export interface CanLinkSnapshot {
  status: CanLinkStatus;
  error: string;
  /** 本次连接实际使用的物理选择器，未连接时为 null */
  target: string | null;
  frames: CanFrame[];
  rx: number;
  tx: number;
  gaps: number;
}

const INITIAL: CanLinkSnapshot = {
  status: 'idle',
  error: '',
  target: null,
  frames: [],
  rx: 0,
  tx: 0,
  gaps: 0,
};

interface ChannelLease {
  count: number;
  /** 是否由页面自己打开（断开时才需要 DELETE） */
  owned: boolean;
}

const leases = new Map<string, ChannelLease>();

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function api(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<any> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), init?.timeoutMs ?? 8000);
  try {
    const res = await fetch(API + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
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

function channelSelector(c: any): string {
  const base = c?.uid || c?.serial;
  return base ? `${base}/${c?.port}` : '';
}

/** 向指定物理通道发一帧 CAN 报文（失败静默，下一拍自动重试） */
export async function postCanFrame(selector: string, id: string, data: string): Promise<void> {
  try {
    await api('/messages', {
      method: 'POST',
      body: JSON.stringify({ channel: selector, id, data }),
      timeoutMs: 2000,
    });
  } catch {
    /* 单次发送失败不阻塞页面 */
  }
}

async function acquireChannel(selector: string): Promise<void> {
  const existing = leases.get(selector);
  if (existing) {
    existing.count++;
    return;
  }
  const body = await api('/channels', { timeoutMs: 5000 });
  const raw: any[] = Array.isArray(body?.channels) ? body.channels : [];
  const alreadyOpen = raw.some(
    (c) => c && c.open && c.bus === 'can' && channelSelector(c) === selector,
  );
  let owned = false;
  if (!alreadyOpen) {
    await api('/channels', {
      method: 'POST',
      body: JSON.stringify({
        channel: selector,
        mode: 'normal',
        nominal_bitrate: CAN_BITRATE,
        termination: CAN_TERMINATION,
      }),
    });
    owned = true;
  }
  leases.set(selector, { count: 1, owned });
}

async function releaseChannel(selector: string): Promise<void> {
  const lease = leases.get(selector);
  if (!lease) return;
  lease.count--;
  if (lease.count > 0) return;
  leases.delete(selector);
  if (!lease.owned) return;
  try {
    await api(`/channels/${encodeURIComponent(selector)}`, { method: 'DELETE' });
  } catch {
    /* 关不掉也会随 web 重启清掉，不阻塞 UI */
  }
}

class CanLinkStore {
  private snap: CanLinkSnapshot = { ...INITIAL };
  private listeners = new Set<() => void>();
  /** 逐帧实时回调（不经过批量缓冲，供 SWM 面板等需要最低延迟的解码用） */
  private frameListeners = new Set<(frame: CanFrame) => void>();
  private es: EventSource | null = null;
  private pending: CanFrame[] = [];
  private flushTimer: number | null = null;
  private seq = 0;
  /** 连接请求序号：连接途中被断开时作废仍在飞的请求 */
  private gen = 0;
  /** 当前这份订阅持有的通道租约 */
  private leaseSelector: string | null = null;
  /** SWM 页连接期间的 NM 唤醒定时器 */
  private nmTimer: number | null = null;

  constructor(private readonly page: CanLinkPage) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): CanLinkSnapshot => this.snap;

  /** 订阅每一帧（SSE 收到即回调，不等待 Trace 批量刷新） */
  subscribeFrames = (listener: (frame: CanFrame) => void) => {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  };

  private emit() {
    this.snap = { ...this.snap };
    this.listeners.forEach((l) => l());
  }

  /** 报文可能很密，合并成 100ms 一批再通知 React */
  private scheduleFlush() {
    if (this.flushTimer !== null) return;
    this.flushTimer = window.setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, FLUSH_MS);
  }

  private flush() {
    if (this.pending.length === 0) return;
    const batch = this.pending;
    this.pending = [];
    const frames = [...batch.reverse(), ...this.snap.frames].slice(0, MAX_FRAMES);
    this.snap = { ...this.snap, frames };
    this.emit();
  }

  async connect() {
    if (this.snap.status === 'connecting' || this.snap.status === 'open') return;
    if (typeof EventSource === 'undefined') {
      this.snap = { ...this.snap, status: 'error', error: 'SSE is not available — open this page over http://' };
      this.emit();
      return;
    }

    const gen = ++this.gen;
    this.snap = { ...this.snap, status: 'connecting', error: '', target: null };
    this.emit();

    await channelConfig.ensureDevice();
    if (gen !== this.gen) return;
    const resolved = channelConfig.resolve(this.page);
    if (!resolved) {
      this.snap = {
        ...this.snap,
        status: 'error',
        error: channelConfig.getSnapshot().deviceError || 'XL2 not detected — check the USB connection',
      };
      this.emit();
      return;
    }

    this.snap = { ...this.snap, target: resolved.selector };
    this.emit();
    try {
      await acquireChannel(resolved.selector);
    } catch (error) {
      if (gen !== this.gen) return;
      this.snap = {
        ...this.snap,
        status: 'error',
        error: `Failed to open ${resolved.label} (${resolved.selector}): ${errorText(error)}`,
      };
      this.emit();
      return;
    }
    if (gen !== this.gen) {
      // 连接途中被断开：把刚拿到的租约还回去
      void releaseChannel(resolved.selector);
      return;
    }
    this.leaseSelector = resolved.selector;

    const url = `${API}/messages/stream?channel=${encodeURIComponent(resolved.selector)}&from=now`;
    const es = new EventSource(url);
    this.es = es;

    es.onopen = () => {
      if (this.es !== es) return;
      this.snap = { ...this.snap, status: 'open' };
      this.emit();
      if (this.page === 'swm') this.startNmWake(resolved.selector);
    };

    es.onerror = () => {
      if (this.es !== es) return;
      this.closeStream();
      const selector = this.leaseSelector;
      this.leaseSelector = null;
      if (selector) void releaseChannel(selector);
      this.snap = { ...this.snap, status: 'error', error: 'Connection lost (channel closed or BMCLI stopped)' };
      this.emit();
    };

    es.addEventListener('message', (e) => {
      if (this.es !== es) return;
      let ev: any;
      try {
        ev = JSON.parse((e as MessageEvent).data);
      } catch {
        return;
      }
      if (ev?.event_kind !== 'rx_frame' && ev?.event_kind !== 'tx_complete') return;
      const dir: 'rx' | 'tx' = ev.direction === 'tx' ? 'tx' : 'rx';
      const frame: CanFrame = {
        seq: ++this.seq,
        at: Date.now(),
        dir,
        id: Number(ev.id) || 0,
        dlc: Number(ev.dlc) || 0,
        data: String(ev.data || ''),
        kind: String(ev.event_kind),
        flags: Number(ev.flags) || 0,
      };
      this.frameListeners.forEach((l) => l(frame));
      this.pending.push(frame);
      if (dir === 'tx') this.snap = { ...this.snap, tx: this.snap.tx + 1 };
      else this.snap = { ...this.snap, rx: this.snap.rx + 1 };
      // 计数也走批量通知，避免每帧触发渲染
      this.scheduleFlush();
    });

    es.addEventListener('gap', () => {
      if (this.es !== es) return;
      this.snap = { ...this.snap, gaps: this.snap.gaps + 1 };
      this.emit();
    });
  }

  async disconnect() {
    this.gen++;
    this.closeStream();
    const selector = this.leaseSelector;
    this.leaseSelector = null;
    this.snap = { ...this.snap, status: 'idle', error: '', target: null };
    this.emit();
    if (selector) await releaseChannel(selector);
  }

  /** Config 里改了本页使用的通道且当前已连接：断开旧通道，按新配置重连 */
  async applyConfigChange() {
    const active = this.snap.status === 'open' || this.snap.status === 'connecting';
    if (!active) return;
    await this.disconnect();
    await this.connect();
  }

  /** SWM 连接期间周期发 NM 唤醒帧；通道断开/SSE 失败时停发 */
  private startNmWake(selector: string) {
    if (this.nmTimer !== null) return;
    const send = () => {
      void postCanFrame(selector, SWM_NM_ID, SWM_NM_DATA);
    };
    send();
    this.nmTimer = window.setInterval(send, SWM_NM_INTERVAL_MS);
  }

  private stopNmWake() {
    if (this.nmTimer === null) return;
    window.clearInterval(this.nmTimer);
    this.nmTimer = null;
  }

  private closeStream() {
    this.stopNmWake();
    if (this.es) {
      this.es.close();
      this.es = null;
    }
    if (this.flushTimer !== null) {
      window.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.flush();
  }

  /** 清空行，不清计数（与 CWCM / BTA 页一致） */
  clearFrames() {
    this.snap = { ...this.snap, frames: [] };
    this.emit();
  }
}

const stores: Record<CanLinkPage, CanLinkStore> = {
  swm: new CanLinkStore('swm'),
  sws: new CanLinkStore('sws'),
  wdcm: new CanLinkStore('wdcm'),
  wdcm2: new CanLinkStore('wdcm2'),
};

export function getCanLink(page: CanLinkPage): CanLinkStore {
  return stores[page];
}
