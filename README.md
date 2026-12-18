# JLR Hardware Test Rig — HMI

车轮硬件测试台架（Hardware Test Rig）的人机界面。深色工业风，
用于台架联调与演示：四门车窗、方向盘模块（SWM）、拨杆开关（SWS）、
中央有线充电（CWCM）、WCCM 蓝牙耳机音频（WCCM-BT）、无线充电（WDCM）。

React 18 + TypeScript + Vite 5，零 UI 库，样式集中在 `src/styles.css`。

## 快速开始

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 类型检查 + 生产构建（dist/）
npm run preview  # 预览 dist/，http://localhost:4173
```

Windows 台架上可直接双击 `start-hmi-once.bat`（自动拉起 BMCLI Web + 4173 预览并用 Chrome 打开）
或 `start-hmi.bat`（仅起 4173 预览并打开浏览器）。
树莓派 kiosk 用 `deploy/` 下的脚本部署。

## 设计基准

所有页面按 **1280×720 (16:9)** 固定画布排版，运行时按
`min(窗口宽/1280, 窗口高/720)` 整体等比缩放居中。
因此无论 1280×720、1920×1080 还是 4K，排布与视觉比例完全一致。

> 改布局前请先读 [AGENTS.md](./AGENTS.md) 第 3 节的约束。

## 页面

| Tab | 说明 | 状态 |
|---|---|---|
| Windows Testing | 四门车窗 + 中央车辆俯视图 + DRDSP 开关面板（RL/RR 拨杆）+ 真实 LIN Trace | 已接真实 LIN（DRDSP） |
| SWM Testing | 方向盘模块：6 个监控面板（Gear / Turn / High Beam / Wiper / Fog）+ CAN Trace | 已接真实 CAN FD（0x46 解码驱动） |
| SWS Testing | 左右拨杆开关：LED 光条 + 菜单/娱乐/巡航/ADAS 监控 + CAN Trace | 前端完成，等 DBC 解码 |
| CWCM Testing | 中央有线充电：真实 LIN15 收发（「充电」开关 = 通讯/0x3C 休眠）、背光控制、USB 口 LED 跟随信号、LIN Trace | 已接真实 LIN（XL2 CH3） |
| WCCM-BT Testing | WCCM 蓝牙：扫描/配对/挂载真帧收发、4 路 UAC 真实出声、ANC/限幅器 + CDC Trace | 已接真实模块 |
| WDCM Testing | 无线充电：实物图、NFC/FOD 实时状态与动画、Charging / Phone As Key 真实信号面板、右侧 TEST（NM 开关）与 Configuration Area（PowerMode / KeyScanImminent / SOTAPrepRequest），底部两路独立 CAN Trace（CAN 1 / CAN 2） | 已接真实 CAN 解码（CAN 1 BO 0x1A4；CAN 2 SHAKA 0x123 / 0x70，台架暂未收到帧） |

## WCCM-BT 的两个前提

这一页跟别的页不一样，不开对前提就是“点了没反应”：

1. **必须用 `http://` 打开**（`http://localhost:4173` 这类），且浏览器用 Edge / Chrome。
   `file://` 或局域网 IP 下没有 Web Serial / 音频设备枚举能力。
2. **WCCM 的 COM 口是独占的**：供应商上位机开着时页面连不上，先关掉上位机。

## BMCLI Web / 真机链路前提

Windows / SWM / CWCM 等页面的收发都走本机 **BMCLI Web**（`127.0.0.1:8080`，Vite 已把 `/api` 代理过去）：

```powershell
& "$env:LOCALAPPDATA\Programs\BMCLI\bin\bmcli.exe" web start --project="c:\JLR\70 AI\JLRHWRig" --listen=127.0.0.1:8080
```

- 必须带 `--project=<仓库路径>`（或在仓库目录启动），否则 `/bench` 等接口看不到项目绑定。
- **XL2（BM-USB-XL2，SN 21677 / UID `420E2E51E234`）已接入桌面与树莓派**，物理通道在页面右上角
  `Config` 里选：Windows→CH4（LIN）、SWM→CH2（CAN FD 500K/2M）、CWCM→CH3（LIN 19200）、
  SWS→CH1（CAN FD），WDCM 同时用两路 CAN FD（CAN 1→CH1、CAN 2→CH2，可分别调整），映射存 localStorage。
- SWM 页 `Connect` 会自动打开 CH2 并每 500 ms 发 NM（`0x5D6`）唤醒/保活模块；`Disconnect` 停发 NM。
- WDCM 页两路 `Connect` 后，舞台右侧 `TEST` ON 会每 500 ms 在两路 CAN 发 NM（`0x59E`，BO GWM / SHAKA BCMA）；
  下方 `Configuration Area` 面板提供 3 个网络信号下发（选值即改周期帧）：
  - `PowerMode`：按 DBC 的 `VAL_ 180 PowerMode` 选值，CAN 1 每 40 ms 发 `0xB4 EVC_BCMA_PR06_BO_40`
    （`BO_ 180` 为十进制即 `0xB4`；如 IgnitionOn_2 → `00 00 06 00 00 00 00 00`）
  - `KeyScanImminent`：按 `VAL_ 1019` 选 0/1，CAN 1 每 1000 ms 发 `0x3FB Virtual_RFA_PR_GW_1`（byte6 bit0）
  - `SOTAPrepRequest`：按 `VAL_ 160` 选 0/1/2/3，CAN 2 每 40 ms 发 `0x0A0 EVC_BCMA_PR1_SK_40ms`（CAN FD 64 字节，byte9 bit1..0）。
- 用 `file://` 打开时连不上（相对 `/api` 没有宿主）。

## 当前进度（2026-12-18）

- 六个页面前端均已完成：WCCM-BT 接真实模块；CWCM、Windows（DRDSP）、SWM 已接真实 XL2 并在桌面 / 树莓派真机验证；
  WDCM 已放入 BO / SHAKA 两份默认 DBC 并接真实信号解码（`0x1A4` 驱动 NFC/FOD/充电面板，
  `0x123`/`0x70` 驱动 Phone As Key；未上报显示 `—`，无模拟），右侧有 TEST NM 开关与 Configuration Area（PowerMode / KeyScanImminent / SOTAPrepRequest 下发）；
  SWS 已接 BMCLI 原始 CAN 帧与 DBC 导入，等默认 DBC 到位后做信号解码与点亮。
- 桌面与 Pi 都已接入 XL2（CM4 / Bookworm / aarch64，仓库 `/home/jlr/Rig`）：桌面跑 BMCLI Web + 4173 预览，
  Pi 由 `deploy/kiosk.sh` 用 BMCLI Web `--web-root` 在 8080 同源托管 `dist/`，Chromium 走 XWayland 全屏（`--app --start-fullscreen`，支持 F11 退出全屏，`flock` 单实例）。
- Pi 上 SWM CH2（CAN FD 500K/2M + NM 唤醒）与 CWCM CH3（LIN 19200）真机通信正常；Pi 软件渲染下已做流畅度优化
  （去掉常驻无限 CSS 动画、关闭无障碍树、Trace `content-visibility`、逐帧解码 + rAF 合并渲染，详见 AGENTS.md）。
- 桌面与 Pi 之间用蓝牙 PAN + SSH 密钥直连（`jlr@169.254.44.1`），只走链路本地地址，不改企业网默认路由；
  Pi 整机重启自启串联已验证（`rig-bt-nap.service` + `~/.config/autostart/rig-kiosk.desktop`）。
- 待办：SWS 默认 DBC 与 Stage 2 点亮、Windows DRDSP 背光控制（暂时挂起待换模块）、WCCM-BT 真机台架联调、
  WDCM CAN 2 / SHAKA 台架唤醒与收帧、CWCM LIN Trace 升级（见 AGENTS.md §12）。

## 文档

- [AGENTS.md](./AGENTS.md) — 面向接手开发者 / AI 的完整开发说明（架构、约定、踩坑、验证方法）

## 图片

`src/assets/` 下为实物照片（透明 PNG）。新增或替换图片后需重新标定热区百分比坐标。