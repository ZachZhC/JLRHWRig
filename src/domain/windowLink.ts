/**
 * Windows 页的 LIN 链路（接后排开关面板 DRDSP，经 BMCLI Web）
 *
 * 台架上 XL2 作为主节点模拟 DRDM：
 *   - 周期发 0x26 DRDSP_Req_A（背光 / 童锁 / LED 等主节点信号）
 *   - 周期读 0x20 DRDSP_Res_A（两个摇窗拨杆 RockerSwitch1/2Req_a）
 *   - 连接后轮询 0x24 DRDSP_Res_B 读 6 块零件号
 *
 * 实测注意：LDF 写的是 LIN 1.3 / classic，但实物 DRDSP 返回 enhanced checksum，
 * 用 1.3/classic 会 protocol-error，所以这里按 9.6 kbps + LIN 2.1 + enhanced 打开。
 * 页面上的所有状态都来自真实帧，没有模拟兜底。
 */
import { channelConfig } from './channelConfig';

const API = '/api/v1';
const DRDSP_REQ_ID = 0x26;
const DRDSP_RES_ID = 0x20;
const DRDSP_PART_ID = 0x24;
const CYCLE_MS = 100;
const READ_TIMEOUT_MS = 200;
const WAKE_DELAY_MS = 150;
const TRACE_MAX = 200;
/** DZMLocation_A = 3 → Rear Left（该开关装在左后门） */
const DZM_LOCATION_REAR_LEFT = 3;

type Json = any;

async function api(path: string, init?: RequestInit): Promise<Json> {
  const res = await fetch(API + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.status === 'error') {
    throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  }
  return body;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function openErrorMessage(raw: string): string {
  if (/not currently enumerated/i.test(raw)) {
    return '未找到 XL2 通道（检查 USB 连接与 Config 中的通道配置）';
  }
  return raw;
}

/** LIN 主机侧失败翻成中文，Trace 里直接能看懂 */
function transferErrorMessage(raw: string): string {
  if (/host-timeout|lin_transfer_failed/i.test(raw)) return '模块未应答（LIN 主机超时）';
  return raw;
}

function hex(bytes: ArrayLike<number>): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}

function toBytes(value: unknown): Uint8Array | null {
  if (typeof value === 'string') {
    const clean = value.replace(/[^0-9a-fA-F]/g, '');
    if (!clean || clean.length % 2 !== 0) return null;
    return Uint8Array.from(clean.match(/../g)!.map((pair) => parseInt(pair, 16)));
  }
  if (Array.isArray(value)) {
    const nums = value.filter((n): n is number => typeof n === 'number');
    return nums.length ? Uint8Array.from(nums) : null;
  }
  return null;
}

/** master-read 返回体兼容 { result: {data} } 与 { results: [{data}] } */
function extractFrameData(body: Json): Uint8Array | null {
  return toBytes(body?.result?.data ?? body?.results?.[0]?.data ?? body?.data);
}

function bytesToText(bytes: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const code = bytes[i];
    if (code >= 0x20 && code <= 0x7e) out += String.fromCharCode(code);
  }
  return out;
}

export type LinkState = 'idle' | 'connecting' | 'open' | 'error';

export interface LinkFrame {
  key: number;
  ts: number;
  dir: 'TX' | 'RX' | 'SYS';
  idText: string;
  name: string;
  detail: string;
  tone: 'tx' | 'rx' | 'warn' | 'info';
}

/** RockerSwitch*Req_a：0 Off / 1 Up / 2 Auto Up / 3 Down / 4 Auto Down */
export type RockerState = 0 | 1 | 2 | 3 | 4;

export const ROCKER_LABELS: Record<RockerState, string> = {
  0: 'Off',
  1: 'Up',
  2: 'Auto Up',
  3: 'Down',
  4: 'Auto Down',
};

function decodeRocker(value: number): RockerState {
  return value >= 1 && value <= 4 ? (value as RockerState) : 0;
}

export interface WindowSnapshot {
  link: LinkState;
  linkError: string | null;
  running: boolean;
  rocker1: RockerState;
  rocker2: RockerState;
  backlightStatus: 0 | 1;
  backlightIntensity: number;
  partNo: string;
  partComplete: boolean;
  tx: number;
  rx: number;
  misses: number;
  frames: LinkFrame[];
  _rev: number;
}

const INITIAL: WindowSnapshot = {
  link: 'idle',
  linkError: null,
  running: false,
  rocker1: 0,
  rocker2: 0,
  backlightStatus: 0,
  backlightIntensity: 254,
  partNo: '',
  partComplete: false,
  tx: 0,
  rx: 0,
  misses: 0,
  frames: [],
  _rev: 0,
};

/** 0x26 DRDSP_Req_A：BacklightIntensity(0..7) · DZMLocation(12..14) · BacklightStatus(31) */
function encodeReq(status: 0 | 1, intensity: number): Uint8Array {
  const bytes = new Uint8Array(4);
  bytes[0] = Math.max(0, Math.min(254, Math.round(intensity)));
  bytes[1] = (DZM_LOCATION_REAR_LEFT << 4) & 0x70;
  bytes[2] = 0;
  bytes[3] = status ? 0x80 : 0x00;
  return bytes;
}

function describeReq(status: 0 | 1, intensity: number): string {
  const pct = ((Math.max(0, Math.min(254, intensity)) * 0.3937)).toFixed(0);
  return `Backlight ${status ? 'ON' : 'OFF'} / ${intensity} (${pct}%) · DZM Rear Left`;
}

class WindowLinkStore {
  private snapshot: WindowSnapshot = INITIAL;
  private listeners = new Set<() => void>();
  private rev = 0;
  private frameKey = 0;
  private generation = 0;
  private connectGen = 0;
  private timer: number | null = null;
  private failures = 0;
  private closing = false;
  private selector = '';
  private channelLabel = '';
  /** 0x24 零件号 6 个块的原始字节，未收到为 null */
  private partBlocks: (Uint8Array | null)[] = [null, null, null, null, null, null];

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private notify(patch: Partial<WindowSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, _rev: ++this.rev };
    this.listeners.forEach((listener) => listener());
  }

  private push(
    dir: LinkFrame['dir'],
    idText: string,
    name: string,
    detail: string,
    tone: LinkFrame['tone'],
  ) {
    const frames = [
      { key: ++this.frameKey, ts: Date.now(), dir, idText, name, detail, tone },
      ...this.snapshot.frames,
    ].slice(0, TRACE_MAX);
    this.notify({ frames });
  }

  async connect() {
    if (this.snapshot.link === 'open' || this.snapshot.link === 'connecting') return;
    const gen = ++this.connectGen;
    this.notify({ link: 'connecting', linkError: null, running: false });
    await channelConfig.ensureDevice();
    if (gen !== this.connectGen) return;
    const resolved = channelConfig.resolve('window');
    if (!resolved) {
      const message = channelConfig.getSnapshot().deviceError || 'XL2 未检测到（检查 USB 连接）';
      this.notify({ link: 'error', linkError: message });
      this.push('SYS', '—', 'LINK', `打开失败：${message}`, 'warn');
      return;
    }
    const selector = resolved.selector;
    this.selector = selector;
    this.channelLabel = resolved.label;
    try {
      await api('/channels', {
        method: 'POST',
        body: JSON.stringify({
          channel: selector,
          mode: 'master',
          bitrate: '9600',
          pullup: '1k',
          power: 'off',
          lin_version: '2.1',
          checksum: 'enhanced',
        }),
      });
    } catch (error) {
      if (gen !== this.connectGen) return;
      const message = openErrorMessage(errorText(error));
      this.notify({ link: 'error', linkError: message });
      this.push('SYS', '—', 'LINK', `打开失败：${message}`, 'warn');
      return;
    }
    if (gen !== this.connectGen) {
      if (this.snapshot.link !== 'idle' && this.snapshot.link !== 'error') return;
      try {
        await api(`/channels/${encodeURIComponent(selector)}`, { method: 'DELETE' });
      } catch {
        /* 关不掉也会随 web 重启清掉，不阻塞 UI */
      }
      if (this.snapshot.link !== 'error') {
        this.notify({ link: 'idle', linkError: null, running: false });
        this.push('SYS', '—', 'LINK', 'Connect cancelled — channel closed again', 'info');
      }
      return;
    }
    this.failures = 0;
    this.partBlocks = [null, null, null, null, null, null];
    // 重连视为新会话：拨杆状态与零件号归零，背光设定保留
    this.notify({
      link: 'open',
      linkError: null,
      running: true,
      tx: 0,
      rx: 0,
      misses: 0,
      rocker1: 0,
      rocker2: 0,
      partNo: '',
      partComplete: false,
    });
    this.push(
      'SYS',
      '—',
      'LINK',
      `Channel ${this.selectorLabel()} opened (9.6 kbps · LIN 2.1 · enhanced · DRDM master)`,
      'info',
    );
    const runGen = ++this.generation;
    this.timer = window.setTimeout(() => this.tick(runGen), WAKE_DELAY_MS);
  }

  private selectorLabel(): string {
    if (!this.selector) return this.channelLabel || 'XL2 LIN channel';
    return `${this.channelLabel} · ${this.selector}`;
  }

  async disconnect() {
    if (this.closing) return;
    this.closing = true;
    this.connectGen++;
    try {
      await this.closeChannel();
    } finally {
      this.closing = false;
    }
  }

  /** Config 改了 Windows 的 LIN 通道且当前已连接：按新配置断开重连 */
  async applyConfigChange() {
    const active = this.snapshot.link === 'open' || this.snapshot.link === 'connecting';
    if (!active) return;
    await this.disconnect();
    await this.connect();
  }

  private async closeChannel() {
    this.stopLoop();
    if (this.snapshot.link !== 'open') {
      this.notify({ link: 'idle', linkError: null, running: false });
      return;
    }
    try {
      await api(`/channels/${encodeURIComponent(this.selector)}`, { method: 'DELETE' });
      this.notify({
        link: 'idle',
        linkError: null,
        running: false,
        rocker1: 0,
        rocker2: 0,
      });
      this.push('SYS', '—', 'LINK', 'Channel closed', 'info');
    } catch (error) {
      const message = errorText(error);
      this.notify({ link: 'error', linkError: message, running: false, rocker1: 0, rocker2: 0 });
      this.push('SYS', '—', 'LINK', `关闭失败：${message}`, 'warn');
    }
  }

  setBacklightStatus(value: 0 | 1) {
    this.notify({ backlightStatus: value });
  }

  setBacklightIntensity(value: number) {
    this.notify({ backlightIntensity: Math.max(0, Math.min(254, Math.round(value))) });
  }

  clearFrames() {
    this.notify({ frames: [] });
  }

  private sendFrame(
    id: number,
    type: 'master-write' | 'master-read',
    data: string | undefined,
    dlc: number,
    timeout = 0,
  ) {
    return api('/messages', {
      method: 'POST',
      body: JSON.stringify({
        channel: this.selector,
        id,
        type,
        ...(data ? { data } : {}),
        dlc,
        checksum: 'enhanced',
        ...(timeout ? { timeout_ms: timeout } : {}),
      }),
    });
  }

  private stopLoop() {
    this.generation++;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async tick(gen: number) {
    if (gen !== this.generation || !this.snapshot.running) return;
    const { backlightStatus, backlightIntensity } = this.snapshot;
    const data = hex(encodeReq(backlightStatus, backlightIntensity));
    try {
      await this.sendFrame(DRDSP_REQ_ID, 'master-write', data, 4);
      if (gen !== this.generation) return;
      this.notify({ tx: this.snapshot.tx + 1 });
      this.push('TX', '0x26', 'DRDSP_Req_A', describeReq(backlightStatus, backlightIntensity), 'tx');

      const body = await this.sendFrame(DRDSP_RES_ID, 'master-read', undefined, 4, READ_TIMEOUT_MS);
      if (gen !== this.generation) return;
      const bytes = extractFrameData(body);
      if (!bytes) {
        this.failures++;
        this.notify({ misses: this.snapshot.misses + 1 });
        this.push('RX', '0x20', 'DRDSP_Res_A', '无数据返回（模块未应答）', 'warn');
      } else {
        this.failures = 0;
        const rocker1 = decodeRocker(bytes[1] & 0x07);
        const rocker2 = decodeRocker((bytes[1] >> 3) & 0x07);
        this.notify({ rx: this.snapshot.rx + 1, rocker1, rocker2 });
        this.push(
          'RX',
          '0x20',
          'DRDSP_Res_A',
          `Rocker 1 ${ROCKER_LABELS[rocker1]} · Rocker 2 ${ROCKER_LABELS[rocker2]} · [${hex(bytes)}]`,
          'rx',
        );
      }
      if (!this.snapshot.partComplete) await this.pollPartNumber(gen);
    } catch (error) {
      this.failures++;
      this.notify({ misses: this.snapshot.misses + 1 });
      this.push('SYS', '0x26/0x20', 'LIN traffic', `Failed: ${transferErrorMessage(errorText(error))}`, 'warn');
    }
    if (gen !== this.generation || !this.snapshot.running) return;
    const delay = this.failures >= 3 ? 500 : CYCLE_MS;
    this.timer = window.setTimeout(() => this.tick(gen), delay);
  }

  /** 0x24：模块按块循环返回 4 字节零件号 + 块号，收齐 0..5 拼成完整料号 */
  private async pollPartNumber(gen: number) {
    try {
      const body = await this.sendFrame(DRDSP_PART_ID, 'master-read', undefined, 8, READ_TIMEOUT_MS);
      if (gen !== this.generation) return;
      const bytes = extractFrameData(body);
      if (!bytes || bytes.length < 5) return;
      const blockNo = bytes[4] & 0x07;
      if (blockNo > 5 || this.partBlocks[blockNo]) return;
      const chunk = bytes.slice(0, 4);
      this.partBlocks[blockNo] = chunk;
      this.push(
        'RX',
        '0x24',
        'DRDSP_Res_B',
        `block ${blockNo} "${bytesToText(chunk)}"`,
        'rx',
      );
      if (!this.partBlocks.every((b) => b !== null)) return;
      const partNo = this.partBlocks.map((b) => bytesToText(b!)).join('').trim();
      this.notify({ partNo, partComplete: true });
      this.push('SYS', '0x24', 'DRDSP part number', partNo || '—', 'info');
    } catch {
      /* 零件号读取失败不打断主轮询，下个周期再试 */
    }
  }
}

export const windowLink = new WindowLinkStore();
