/**
 * XL2 通道配置弹窗
 *
 * 指定每个测试页面使用 XL2 的哪一路（CH1/CH2 = CAN FD，CH3/CH4 = LIN）。
 * 不兼容的通道仍然列出但置灰不可选；保存后已连接的页面会按新通道自动重连。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  XL2_CHANNELS,
  XL2_TARGETS,
  channelConfig,
  type Xl2ChannelMap,
  type Xl2TargetKey,
} from '../domain/channelConfig';
import { cwcmLink } from '../domain/cwcmLink';
import { windowLink } from '../domain/windowLink';
import { getCanLink, type CanLinkPage } from '../domain/canLink';

interface ChannelConfigModalProps {
  onClose: () => void;
}

export function ChannelConfigModal({ onClose }: ChannelConfigModalProps) {
  const snap = useSyncExternalStore(channelConfig.subscribe, channelConfig.getSnapshot);
  const [draft, setDraft] = useState<Xl2ChannelMap>(() => ({ ...snap.map }));

  useEffect(() => {
    channelConfig.init();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const device = snap.device;
  const selectorOf = (key: Xl2TargetKey) =>
    device ? `${device.uid}/${draft[key]}` : '—';

  const save = () => {
    const changed = XL2_TARGETS.filter((t) => draft[t.key] !== snap.map[t.key]).map(
      (t) => t.key,
    );
    channelConfig.save(draft);
    onClose();
    // 已连接的页面按新通道断开重连；未连接的页面保持不动，等用户点 Connect
    for (const key of changed) {
      if (key === 'cwcm') void cwcmLink.applyConfigChange();
      else if (key === 'window') void windowLink.applyConfigChange();
      else void getCanLink(key as CanLinkPage).applyConfigChange();
    }
  };

  const singleTargets = XL2_TARGETS.filter((t) => t.key !== 'wdcm' && t.key !== 'wdcm2');
  const wdcmTargets = XL2_TARGETS.filter((t) => t.key === 'wdcm' || t.key === 'wdcm2');

  const renderTargetControls = (target: (typeof XL2_TARGETS)[number]) => (
    <>
      <select
        className="cfg-select"
        value={String(draft[target.key])}
        onChange={(e) =>
          setDraft((prev) => ({ ...prev, [target.key]: Number(e.target.value) }))
        }
        aria-label={`${target.label} XL2 channel`}
      >
        {XL2_CHANNELS.map((ch) => (
          <option
            key={ch.port}
            value={String(ch.port)}
            disabled={ch.bus !== target.bus}
          >
            Channel {ch.number} · {ch.busLabel}
          </option>
        ))}
      </select>
      <span className="cfg-target" title={selectorOf(target.key)}>
        {selectorOf(target.key)}
      </span>
    </>
  );

  return (
    <div
      className="cfg-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="XL2 channel configuration"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cfg-dialog">
        <div className="cfg-head">
          <div>
            <div className="cfg-title">XL2 Channel Config</div>
            <div className="cfg-sub">Choose which XL2 channel each test page uses</div>
          </div>
          <button
            type="button"
            className="bta-btn is-mini"
            onClick={() => void channelConfig.refreshDevice()}
            disabled={snap.loading}
          >
            {snap.loading ? 'Detecting…' : 'Refresh'}
          </button>
        </div>

        <div className={`cfg-device ${device ? '' : snap.loading ? 'is-loading' : 'is-err'}`}>
          <span className="cfg-device-dot" />
          {device ? (
            <span>
              {device.product} · SN {device.serial} · UID {device.uid}
              {device.firmware ? ` · FW ${device.firmware}` : ''}
            </span>
          ) : (
            <span>{snap.loading ? 'Detecting XL2…' : snap.deviceError || 'XL2 not detected'}</span>
          )}
        </div>

        <div className="cfg-rows">
          {singleTargets.map((target) => (
            <div className="cfg-row" key={target.key}>
              <span className="cfg-page">{target.label}</span>
              <span className={`cfg-bus is-${target.bus}`}>
                {target.bus === 'can' ? 'CAN FD' : 'LIN'}
              </span>
              {renderTargetControls(target)}
            </div>
          ))}

          {/* WDCM 需要两路 CAN：左侧共用页面名，右侧分两行选通道，视觉上是一个整体 */}
          <div className="cfg-row is-group">
            <div className="cfg-group-id">
              <span className="cfg-page">WDCM Testing</span>
              <span className="cfg-bus is-can">CAN FD ×2</span>
            </div>
            <div className="cfg-group-lines">
              {wdcmTargets.map((target) => (
                <div className="cfg-line" key={target.key}>
                  <span className="cfg-line-label">
                    {target.key === 'wdcm' ? 'CAN 1' : 'CAN 2'}
                  </span>
                  {renderTargetControls(target)}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="cfg-note">
          CH1 / CH2 are CAN FD, CH3 / CH4 are LIN — incompatible channels are disabled.
          <br />
          WCCM-BT Testing uses USB serial and does not use XL2. Windows and CWCM are both LIN
          masters — give them separate channels (defaults: CWCM CH3, Windows CH4).
          <br />
          WDCM Testing uses two CAN FD channels at once (CAN 1 / CAN 2, defaults CH1 + CH2) —
          both can stay connected at the same time.
        </div>

        <div className="cfg-note">
          Connected pages reconnect on the new channel after saving. The mapping is stored
          in this browser (localStorage), so it survives reloads.
        </div>

        <div className="cfg-actions">
          <button type="button" className="bta-btn is-mini" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="bta-btn is-mini is-primary" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
