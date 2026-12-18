# AGENTS.md — JLR 硬件测试台架 HMI 开发说明

> 本文件是**写给接手的 AI / 开发者**的交接文档。请先完整读一遍再动代码。
> 最后更新：2026-12-18（**WDCM 顶部徽章精简**：舞台标题行两个状态徽章去掉多余的 `Detect` 字样，
> 改为 `NFC · IDLE/DETECTED` 与 `FOD · IDLE/DETECTED`，驱动逻辑不变）
>
> 2026-12-18（**WDCM 右侧 Configuration Area：PowerMode / KeyScanImminent / SOTAPrepRequest**：
> 舞台右侧原控制区改为带标题的 `Configuration Area` 面板，`TEST` 开关保留在面板上方；
> 面板内 3 个下拉选择网络信号值并周期发送：
> `PowerMode` → CAN 1 每 40 ms 发 `0xB4 EVC_BCMA_PR06_BO_40`（改值重发）；
> `KeyScanImminent` → CAN 1 每 1000 ms 发 `0x3FB Virtual_RFA_PR_GW_1`（byte6 bit0，0/1）；
> `SOTAPrepRequest` → CAN 2 每 40 ms 发 `0x0A0 EVC_BCMA_PR1_SK_40ms`（CAN FD 64 字节，byte9 bit1..0，0/1/2/3）；
> **修正上一版 PowerMode 帧 ID 错误**：DBC `BO_` 是十进制，`BO_ 180` = `0xB4`（之前误写 `0x180`）；
> 真机实测 CAN 1 TX `0x0B4`（IgnitionOn_2 → `00 00 06 00 00 00 00 00`）/ `0x3FB`、RX `0x1A4`，
> CAN 2 TX `0x0A0` 64 字节（byte9=01）与 `0x59E`；截图确认面板无溢出/重叠）
>
> 2026-12-18（**WDCM 顶部测试控制：TEST 开关 + PowerMode 选择**：舞台右上角新增
> `TEST` ON/OFF 按钮（ON 时对两路已连接的 CAN 每 500 ms 发 NM `0x59E` `10 01 00 00 00 00 00 00`，
> CAN 1 = BO GWM NM，CAN 2 = SHAKA BCMA NM）与 `PowerMode` 下拉（按 `VAL_ 180 PowerMode` 选值，
> CAN 1 每 40 ms 发 `0xB4 EVC_BCMA_PR06_BO_40`，如 IgnitionOn_2 → `00 00 06 00 00 00 00 00`）；
> `canLink.ts` 抽出 `postCanFrame`，WDCM 发送用顺序 `setTimeout` 避免请求堆叠；
> 真机实测 TEST ON 后 CAN 1 收到 `0x1A4`、Trace 显示 TX `0x59E` / `0xB4`，CAN 2 TX `0x59E` 但台架仍无 RX）
>
> 2026-12-18（**WDCM 状态显示接真实 CAN 信号解码**：放入用户提供的两份 DBC ——
> `public/dbc/wdcm.dbc`（BO / Classic CAN 500K）与 `public/dbc/wdcm2.dbc`（SHAKA / CAN FD 500K/2M）；
> 新增 `domain/wdcm.ts`：`0x1A4 WDCM_PR_GW_1` 解码 Device / Charge / Fault / NFC / FOD，
> `0x123 EVC_WDCM_SP1_SH` 与 `0x70 EVC_PKCM_PR1_SK_20ms` 解码 Phone As Key；
> WDCM 页删除充电档位与 Phone As Key 的手动模拟控件，顶部 NFC/FOD 改为只读状态，底部两块状态面板
> 与两组硬件动效由真实解码驱动，未连接/未上报一律显示 `—`；真机实测 CH1 发 BO GWM NM `0x59E`
> 唤醒后收到 `0x1A4`（台架数据 `00 00 00 00 00 00 00 00`），页面显示 `IDLE / NO DEVICE / NOT CHARGING / NO FAULT`；
> CAN 2 SHAKA 台架暂未收到帧，对应行保持 `—`）
>
> 2026-12-18（**WDCM 支持同时接入两路 CAN**：`channelConfig.ts` 新增 `wdcm2` 目标，
> Config 弹窗把 WDCM 合并成一个框（左侧共用 `WDCM Testing` + `CAN FD ×2`，右侧分 `CAN 1` / `CAN 2` 两行，
> 默认 CH1+CH2，可分别改通道）；
> `canLink.ts` 增加独立的 `wdcm2` store，`dbcStore.ts` / `CanTrace` 支持第二个 DBC（`wdcm2`、
> `hmi.dbc.v1.wdcm2`、默认 `public/dbc/wdcm2.dbc`）；WDCM 页底部并排两个 `CanTrace`，
> 两路可同时 Connect / Disconnect、各自 Import DBC，页面其余 NFC/FOD/档位仍为前端模拟）
>
> 2026-12-17（**树莓派流畅度诊断与优化**：实测 CM4 无降频/欠压（`get_throttled=0x0`、1.5 GHz、56 °C、
> 内存充足），根因是软件渲染（`gbm_wrapper.cc Failed to export buffer to dma_buf`）下无限 CSS 动画强制持续出帧：
> 顶栏 Config 呼吸点（每页常驻）空载就占 renderer ~32% + gpu ~25%，SWM/SWS 激活光晕 `glow-pulse` 同理；
> 已把 `.chip .dot`、`.hotspot-glow` 改为静态，空载 renderer 32%→~6%、gpu 25%→~6%，
> SWM 100 Hz Trace 连接时 renderer 70-76%→55-61%、gpu 23-26%→8-17%；`kiosk.sh` 用
> `CHROMIUM_USER_FLAGS="--disable-renderer-accessibility"` 覆盖系统默认强加的 `--force-renderer-accessibility`；
> `.can-frame` 加 `content-visibility: auto`。剩余差距来自 CM4 软件光栅化与 BMCLI SSE 60-70 ms 突发，属硬件上限）
>
> 2026-12-17（**SWM 档杆快速拨动卡滞优化**：0x46 仍逐帧立即解码，但 React `setState`
> 用 `requestAnimationFrame` 合并，每显示帧最多渲染一次最新值（状态机顺序不丢）；
> `CanTrace` 整体 `memo`，面板值变化不再带动 200 行 Trace 重新 reconcile；
> `value-flash` 动画去掉软件渲染昂贵的 `filter: brightness`，改 opacity/transform 并缩短到 0.22s）
>
> 2026-12-17（**SWM 面板显示延迟优化**：`canLink` 新增逐帧回调 `subscribeFrames`，
> `SWMTesting` 改为 SSE 收到的 `0x46` 立即解码，且只在面板值变化时才 `setState`；页面不再订阅整份
> Trace 快照（只订阅 `status` 字符串），Trace 批量刷新 100ms→200ms、`FrameRow` 加 `memo`，
> 大幅减少树莓派上 200 行 Trace 高频重渲染和整页重绘；实测 BMCLI SSE 自身有 ~60-70ms 突发批量到达，
> HMI 侧不再额外叠加 100ms 批处理 + 两段式 effect 渲染）
>
> 2026-12-17（**树莓派 kiosk 支持 F11 退出全屏并保持窗口模式**：`deploy/kiosk.sh`
> 改用 `--app="$APP_URL" --start-fullscreen`（原来的 `--kiosk` 会屏蔽 F11），开机仍无地址栏全屏；
> 实测 F11 退出后窗口模式持续保持（几何监视无变化），再按 F11 恢复全屏；另加 `flock`
> 单实例看门狗 + 启动时清理残留的 rig-kiosk profile Chromium，避免重复启动叠出多个窗口
> （按 F11 只退掉最上层窗口，后面还压着一个全屏窗口，看起来像"退出后又自动全屏"））
>
> 2026-12-17（**SWM 接真实 CAN FD + DBC 解码**：默认 `public/dbc/swm.dbc`
> （SWM_A_MOTION1 NCR26Q1，`0x46 EVC_SWM_PR1_M1_10ms` 64 字节 CAN FD / 10 ms，500K+2M）；
> `domain/dbc.ts` 增加 Intel/Motorola 信号解码，SWM 页 6 个监控面板改由真实 `0x46` 解码驱动
> （Gear/Turn/HighBeam/FrontWiper/RearWiper/Fog），热区只反映状态不再模拟点击；未连接/未上报显示 `—`；
> Config 默认 SWM 改到 CH2。**实测唤醒+保活开关**：XL2 CH2 500K/2M 打开后总线全静默、发探测帧无 ACK 是模块在休眠；
> SWM 页 `Connect` 后后台每 500 ms 发 NM（`0x5D6`，`10 01 00 00 00 00 00 00`，active wakeup），
> 模块 <0.5 s 开始发 `0x46`/`0x3E0`/`0x3E1`；`Disconnect` 停发 NM 后数秒模块休眠、通道自动 DELETE）
>
> 2026-12-17（**Windows Testing 接真实 LIN（DRDSP 开关面板）**：`domain/windowLink.ts`
> 让 XL2 当主节点（默认 Config CH4，`<UID>/3`），9.6 kbps / LIN 2.1 / **enhanced** / master；
> 周期发 `0x26 DRDSP_Req_A`、读 `0x20 DRDSP_Res_A`（两个摇窗拨杆 → RL/RR）、连上后轮询 `0x24`
> 读 6 块零件号（实测 `V8E2-14D340-CB`）；**已知问题：背光 ON/OFF 与亮度暂未生效**（详见 §7/§12，待换模块前先搁置）；
> 四门图保留，但只有 RL/RR 有真实拨杆输入（FL/FR 显示 NO SIGNAL），位置由拨杆请求跟踪、页面注明无电机反馈；
> 右侧新增 `DRDSP Switch Panel` 卡片（连接/零件号/拨杆/背光）与真实 LIN Trace，默认 LDF 放入 `public/ldf/window.ldf`。
> 实测坑：LDF 写 LIN 1.3/classic，但实物返回 enhanced checksum，按 1.3/classic 会 protocol-error）
>
> 2026-12-17（**顶部 Config 替代 SIM INPUT**：每个测试页指定 XL2 通道 ——
> `domain/channelConfig.ts` + `ui/ChannelConfigModal.tsx`，映射存 localStorage `hmi.xl2-channels.v1`
> （默认 Windows→CH4、SWM→CH2、SWS/WDCM→CH1、CWCM→CH3），物理选择器由 `GET /devices` 的 UID 拼成 `<UID>/<port>`；
> 弹窗列出全部 4 路、不兼容总线置灰（CH1/CH2=CAN FD，CH3/CH4=LIN）；三个 CAN 页拆成各自独立的
> `CanLinkStore` 并改为页面自己 open/DELETE（带租约），`POST /channels` 的 CAN 仲裁参数名是
> `nominal_bitrate`（`bitrate` 仅 LIN）；CWCM 不再查 `/bench` 解析，直接用 Config 的选择器；
> 保存后已连接的页面自动按新通道重连）
> 2026-12-14（**接真实 XL2**：`POST /channels` 只认物理选择器，传逻辑网名 `cwcm-lin`
> 会回 `channel_not_found / channel is not currently enumerated`（`POST /messages` 反而会解析）；
> CWCM 页改成先 `GET /bench` 取 `connections[].channel` 再 open / DELETE；
> BMCLI Web 必须带 `--project=<仓库路径>`（或在仓库目录启动），否则 `/bench` 看不到绑定。
> 台式机上 XL2（SN 21677 / UID 420E2E51E234）绑 `cwcm-lin`→CH3（`/2`）、`window-lin`→CH4（`/3`），
> CAN 两网仍走虚拟通道；模块接插件松动会表现为整条链路全静默，重插即可）
> 2026-12-01（**三处稳定性修补**：CWCM LIN Trace 改**新帧置顶**（不再往下追加、不靠滚动）；
> 串口被拔/模块掉线后 `readLoop` 异常退出会主动 `port.close()`，**不用刷新页面就能重连**；
> CWCM `connect()` 增加 `connectGen` 序号 —— 连接途中点「断开」会作废那次在飞的 POST 并把刚开的通道
> DELETE 掉（不误删更新的连接），重连时零件号/序列号/errResp 归零）
> 2026-11-30（**树莓派开发机就绪**：仓库克隆到 `/home/jlr/Rig`，Node 18.20.4 + npm 9.2.0，
> `npm ci` / `npm run build` 通过，`dist/` 约 4.6 MB；BMCLI 1.6.9（linux-aarch64）用户级安装 + udev 规则，
> Web 在 `127.0.0.1:8080`（当前 0 通道，等 XL2）；桌面用蓝牙 PAN + SSH 密钥直连 Pi
> （仅链路本地，不改企业网默认路由），访问 BMCLI Web 走 `-L 8080:127.0.0.1:8080`；
> kiosk 改为 BMCLI Web 同源托管 `dist`；BT-NAP 用 systemd 开机自启）
> 2026-11-27（**LIN 两页加 LDF 运行时导入**：Windows 与 CWCM 的 LIN Trace 各加
> `Input LDF`（存 localStorage，key `hmi.ldf.v1.<page>`），CWCM 默认用随包的
> `public/ldf/cwcm.ldf`（用户提供，17 帧 / 97 信号 / 1 条"16 个 Diag*_L15 信号未用"提示），
> Windows 页暂无默认；载入后自检条报 帧数/信号数/警告数，坏行/未支持段逐条列出；
> DBC 与 LDF 共用一个载体 `domain/fileStore.ts` + `ui/TraceFileBar.tsx`；
> **LDF 目前只载入不自检点亮**，0x26/0x27 行为完全不变）
> 2026-11-27（**SWS/SWM 接 BMCLI 真实 CAN + 每页 DBC 运行时导入**：Trace 头栏加
> 通道下拉 / 刷新 / 连接·断开 / RX·TX 计数，原始帧按时戳·方向·ID·DLC·数据滚动显示，断开保留已收行，
> 两页共用一条订阅且页面从不开关通道；**每页独立 DBC**：Trace 最右 `Input DBC` 导入、存 localStorage，
> 没导入时用 `public/dbc/<page>.dbc`，载入后自检条报 报文/信号/警告数（坏行逐条列出）；
> **解码与点灯仍未做**，`Input DBC` 目前只负责把 DBC 载进来）
> 2026-11-27（**WCCM-BT 头栏第一行整行删除**：模块名 / ANC / Limiter / Sync Time / Read State /
> BT Enable 都不要；头栏只剩 `Output … Module …` 一行。协议动作仍在 `bta` 里保留，页面不再暴露；
> **全站 UI 文案改英文**，供英国领导演示；报错/诊断文本可留中文；`<html lang="en">`；
> 因英文更长调整了 Telemetry 名称列宽、SWS 监视卡标题、BT 已配对行状态列/按钮列宽、Zone 声卡下拉选项文案；
> CWCM 拨「充电」ON 时 0x26 默认背光 ON · 100%；Fault(255) 按供应商逻辑图为
> Error Status、不下发 PWM；暂只发 0x26/0x27 两帧；master-read 返回体已实测收紧为 `result.data`）
> 2026-11-26（树莓派部署自检：`.sh` 固定 LF、串口 dialout 权限、Chromium 首启参数；
> WCCM-BT 页接真实模块：Web Serial 打 COM 口、CDC 帧编解码、连上自动握手，**模拟全部删除**；
> CWCM 页接真实 LIN：BMCLI/XL2 当主节点，**充电 ON/OFF 拨动开关**（ON=唤醒+70 ms 调度 /
> OFF=0x3C 休眠，休眠优先于一切）+ 端口 LED 跟随 0x26 信号，**模拟全部删除**）

---

## 1. 项目是什么

车轮测试台架（Hardware Test Rig）的人机界面（HMI）。深色工业风仪表盘，
用一台屏幕模拟真实车上的多个控制模块，用于台架联调与演示。
目前 WCCM-BT 的蓝牙链路、CWCM 与 Windows 的 LIN 链路、SWM 的 CAN FD 链路、WDCM 的双路 CAN 解码已接真实模块并可真机联调
（WDCM CAN 2 / SHAKA 台架暂未收到帧）；SWS 仍为前端完成、等默认 DBC 后做信号解码点亮（其余硬件接入见 §12）。

顶部品牌：`DP-Hardware Team Rig · Test Version v0`，右侧有 `Config` 按钮（XL2 通道配置弹窗）与时钟。

### 六个测试页面（顶部 Tab 切换）

| Tab key | 页面 | 内容 | 状态 |
|---|---|---|---|
| `window` | Windows Testing | 四门车窗（FL/FR/RL/RR）+ 中央车辆俯视图 + DRDSP 开关面板 + 真实 LIN Trace | 已接真实 LIN（DRDSP：两个拨杆 + 背光条） |
| `swm` | SWM Testing | 方向盘模块（Steering Wheel Module）实物图 + 6 个监控面板 + CAN Trace | 已接真实 CAN FD（0x46 解码驱动 6 面板） |
| `sws` | SWS Testing | 左右拨杆开关（Steering Wheel Switch）双实物图 + LED 光条 + 监控面板 + CAN Trace | 已完成 |
| `cwcm` | CWCM Testing | 中央有线充电模块实物图 + LIN15 真实收发（充电=通讯/休眠）+ LIN Trace | 已接真实 LIN（XL2 CH3） |
| `btaudio` | WCCM-BT Testing | WCCM 蓝牙耳机音频：4 条 UAC 音轨（=4 个 Zone）+ **浏览器真实出声的下行播放** + 全局 ANC/限幅器 + 真实 CDC Trace | 已接真实模块（无任何模拟） |
| `wdcm` | WDCM Testing | 无线充电模块实物图 + NFC/FOD 实时状态与动画 + Charging / Phone As Key 状态面板 + 双路 CAN Trace | 已接真实 CAN 解码（CAN 1 BO `0x1A4`；CAN 2 SHAKA `0x123`/`0x70`，台架暂未收到帧） |

> 页面显示名在 `TopBar.tsx` 的 `TABS[].label`；`btaudio` 这页对外叫 **WCCM-BT Testing**，
> 但 Tab key、文件名（`BTAudioTesting.tsx` / `btaudio.ts` / `.bta-*`）仍是历史名，不用跟着改。

---

## 2. 技术栈与运行

- React 18 + TypeScript + Vite 5，无 UI 框架、无状态库、无 CSS 框架（纯手写 CSS）
- 字体：JetBrains Mono（数字/英文）、Orbitron（品牌）、Noto Sans SC（中文），在 `index.html` 预加载
- 只有两个运行时依赖：`react`、`react-dom`

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc --noEmit && vite build，产物在 dist/
npm run preview  # 预览 dist/，http://localhost:4173
```

**Windows 环境注意**：如果终端里 `npm` 找不到，用完整路径
`& "$env:USERPROFILE\.local\lib\nodejs\npm.cmd" run dev`。
`vite.config.ts` 里已设 `base: './'`，目的是让 `dist/` 能用 `file://` 直接在树莓派 kiosk 下打开。

`start-hmi.bat` 是给台架用的双击启动脚本（起 4173 预览 + 打开浏览器）。

`start-hmi-once.bat`（2026-12-17 加）是电脑开机后的一键启动：先用健康接口判断 8080/4173，
没起就分别拉起 BMCLI Web（带 `--project`、最小化窗口）和 4173 预览，等两者都就绪后
用 Chrome 新窗口打开 `http://localhost:4173/`；桌面上的 `启动HMI.bat` 只是 `call` 这个脚本。
两个被最小化的「BMCLI Web」「HMI server」窗口不能关，关掉等于停服务。

**Windows / SWM / CWCM 等真机链路需要 BMCLI Web 在跑**（CAN / LIN 后端）：

```powershell
& "$env:LOCALAPPDATA\Programs\BMCLI\bin\bmcli.exe" web start --project="c:\JLR\70 AI\JLRHWRig" --listen=127.0.0.1:8080
```

必须带 `--project=<仓库路径>`（或在仓库目录启动），否则 `/bench` 等接口看不到项目绑定。

`/api/v1/*` 由 Vite dev（5173）和 preview（4173）的代理转到 `127.0.0.1:8080`，
所以这两条路都能用；**`file://` 打开时 CWCM 页连不上**（相对 `/api` 没有宿主），
WCCM-BT 的串口功能也一样，台架上这两页统一走 http。

**树莓派部署**：`deploy/pack-for-pi.ps1` 在 Windows 上打包（`dist/` + `kiosk.sh` + `setup-pi.sh`），
拷到 Pi 后 `bash setup-pi.sh` 一次性装依赖（Chromium、python3、`dialout` 串口权限、关屏保）
并立即启动；`kiosk.sh` 是崩溃/退出后 2 秒自动重启的看门狗，浏览器名 `chromium` /
`chromium-browser` 两种都探测。`.sh` 由 `.gitattributes` 固定为 LF —— 在 Windows 上手改脚本后
再拷，必须保持 LF，CRLF 会让 Pi 上第一行就报 `$'\r': command not found`。

**树莓派开发机现状（2026-11-30）**：Pi 是 CM4 / Debian 12 Bookworm / aarch64，仓库克隆在
`/home/jlr/Rig`（分支 `main`）。已装 Node v18.20.4 + npm 9.2.0，`npm ci`（68 包）与
`npm run build` 均通过，`dist/` 约 4.6 MB，BMCLI Web 用 `--web-root` 能直接托管 `dist/`。
Pi 上改完代码直接 `npm run build`，不用从 Windows 拷产物。
**2026-12-17 更新**：Pi 已接 XL2（SN 21677 / UID `420E2E51E234`），SWM CH2（CAN FD 500K/2M + NM 唤醒）
与 CWCM CH3（LIN 19200）真机通信已验证；软件渲染流畅度优化见文首 changelog 与 §11。

远程接入走蓝牙 PAN：Pi 当 NAP（`169.254.44.1/16`），Windows 加入后拿链路本地地址，
**没有 DHCP / NAT / 默认路由**，企业网出口不变。SSH 端点是 `jlr@169.254.44.1:22`，
用 ed25519 密钥免密（私钥在操作机的 `~/.ssh/jlrpi_ed25519`，**不要把私钥提交到仓库**；
换电脑时把对应公钥追加到 Pi 的 `~/.ssh/authorized_keys`）：
`ssh -i ~/.ssh/jlrpi_ed25519 jlr@169.254.44.1`；要访问 Pi 上的 BMCLI Web 就加
`-L 8080:127.0.0.1:8080`，然后浏览器开 `http://127.0.0.1:8080`。
PAN 掉线时先看 Windows 的 Bluetooth PAN 网卡是否 `Disconnected`；重连入口是
「控制面板 → 设备和打印机 → 右键 `reTerminal` → 连接时使用 → 接入点」
（Windows 设置页常只显示音频，不显示 PAN）。连上后 `ping 169.254.44.1` 再 SSH。

**掉线原因与"能不能自动"（2026-11-30 取证，别再重复试）**：掉线瞬间 Pi 内核刷
`Bluetooth: Unexpected continuation frame` + bluetoothd 报 HFP 断开；桌面那颗
Realtek USB 蓝牙上同时连着 Bose QC35 II（`MSPower_DeviceEnable=True` 允许省电关它）。
**2026-11-30 整机重启后补到一条更硬的证据**：Pi 自己同时连着 Wi-Fi
（`NewBund-Guest-FO`，`wlan0` 192.168.2.156/22）—— CM4 的 Wi-Fi 与蓝牙是同一颗芯片，
Wi-Fi 常连时 PAN 掉得明显更勤（16:18 加入成功、几十秒就掉，之后连点几次都"无法加入"）。
**Windows 对 PAN 没有自动重连**：`Disable-PnpDevice` 要管理员（标准用户被拒），
`BluetoothFindFirstRadio` 在这颗 Realtek 上返回 1306、`BluetoothSetServiceState` 用不了 ——
无管理员权限下做不到自动加入，每次开机/掉线都要手点一次。
掉线后先做一件事：Windows 设置里把**蓝牙开关关掉 10 秒再打开**（不需要管理员，能清掉这颗
Realtek 的卡死状态；实测之后第二次加入就能成，日志里那段时间一条蓝牙事件都没有），
再走 `Connect Rig (PAN)`。

**2026-11-30 用户决定**：**继续用蓝牙 PAN，接受每次手动加入**（明确不买 USB 网卡、
不找 IT 要管理员）；**Pi 的 Wi-Fi 保留**（拉代码/更新要用），明知它和蓝牙抢芯片也不关。
桌面已建快捷方式 `Connect Rig (PAN)` → `control.exe printers`，
掉线后双击它即可直接到「设备和打印机」，省掉一层翻找。**别再重复提"买网卡 / 找 IT / 关 Wi-Fi"。**

BMCLI 1.6.9（linux-aarch64）已装在 Pi 的用户目录（`~/.local/share/bmcli`，
`~/.local/bin/bmcli` 是符号链接），udev 规则 `/etc/udev/rules.d/99-busmust.rules` 已装；
`bmcli doctor` 正常但当前 0 个通道（XL2 未到）。`bmcli web` 已在
`127.0.0.1:8080` 运行。Windows 本机的 BMCLI Web 已停掉（没有管理员权限装 USB 驱动，
以后统一在 Pi 上跑）。

**kiosk 与 BMCLI 已合并（2026-11-30）**：`deploy/kiosk.sh` 先确保 BMCLI Web 在
`127.0.0.1:8080` 运行，并用 `--web-root` 托管 `dist/` —— HMI 与 `/api` 同源，
不再另起 `python3 -m http.server`（那会和 BMCLI 抢 8080，且 `/api` 没有代理）。
`dist` 先找脚本同级（打包布局），再找 `../dist`（仓库根目录构建）。
找不到 BMCLI 时才退回 8081 的 python 静态服务，此时 CWCM/CAN 页不可用。
BMCLI 已在运行但没托管 HMI 时，kiosk 会 `web stop` 后带 `--web-root` 重启一次。

**kiosk 开机自启（2026-11-30 已验证）**：`setup-pi.sh` 会写
`~/.config/autostart/rig-kiosk.desktop`（Exec 指向 kiosk.sh）；系统里 lightdm 已配
`autologin-user=jlr`，所以开机直接进桌面并全屏拉起 HMI。验证方法：`sudo systemctl restart lightdm`
后等 ~35 s，`pgrep -af kiosk.sh` 有进程、屏幕上是 HMI。
**2026-11-30 16:18 已做过真正的整机重启**：开机 6 分钟后 `rig-bt-nap` active、`btnap0`
拿到 `169.254.44.1/16`、kiosk.sh + Chromium 自动起、`http://127.0.0.1:8080/` 返回
`JLR Hardware Test Rig HMI`、`/api/v1/health` 正常（0 通道）、屏幕全屏 HMI —— 整条链路无人操作跑通。
重启后 Windows 侧 PAN 仍需手点一次（见下面的掉线说明）。
**Chromium 必须加 `--ozone-platform=x11`**：Pi OS Bookworm 的 Wayfire 上原生 Wayland
后端会 SEGV（`status=11/SEGV`，日志只剩 `close object N: 无效的参数`）；旧的
`--use-gl=angle --ignore-gpu-blocklist` 是 X11/BCM 时代参数，在 Bookworm 上同样会崩，已删除。
kiosk 也给 Chromium 固定了 `--user-data-dir=~/.cache/rig-kiosk`。
**全屏与 F11（2026-12-17 实测）**：Chromium 用 `--app="$APP_URL" --start-fullscreen` 启动（不要用
`--kiosk`，它会屏蔽 F11）；开机全屏无地址栏，F11 退出全屏后保持窗口模式不自动恢复，再按 F11 切回全屏。
`kiosk.sh` 用 `/tmp/rig-kiosk.lock` + `flock -n` 保证只有一个看门狗实例，并在启动时 pkill 残留的
rig-kiosk profile Chromium —— 否则叠出两个全屏窗口时按 F11 只退掉最上层，看起来像"退出后过一会儿又自动全屏"。
注意：退出全屏后不要用 Alt+F4 关窗口，看门狗会 2 秒后重新拉起全屏 Chromium。
**Pi 软件渲染性能（2026-12-17 实测）**：kiosk.log 反复 `gbm_wrapper.cc(259) Failed to export buffer to dma_buf`
说明 Bookworm/XWayland 下 GPU 加速不可用、走软件渲染；`/etc/chromium.d/00-rpi-vars` 默认给所有 Chromium
加 `--force-renderer-accessibility`，且系统参数在用户参数之前，只追加 `--disable-renderer-accessibility`
不一定能覆盖，所以 `kiosk.sh` 改用 `CHROMIUM_USER_FLAGS="--disable-renderer-accessibility"` 覆盖整组系统默认参数
（log 里会出现一条 deprecated 警告，可忽略）。软件合成下任何 `animation: ... infinite` 都会让合成器持续 60 fps 出帧：
顶栏呼吸点一个就够让空载 renderer 占 32%、gpu 占 25%；新增常驻动画前先考虑树莓派开销。
台架当前显示布局（2026-12-17 实测）：**DSI-1 1280×720 桌面在左，HDMI 1920×1200 HMI 窗口全屏在右**；
XWayland 总画布 3200×1200，HMI 原点 `(1280, 0)`（xdotool / grim 坐标一致；wmctrl 坐标有偏移不可信）；
1280×720 设计画布在 HDMI 上等比缩放居中。
远程截图用 `grim`（构建里 jpeg 支持关闭）：`grim a.png && convert a.png -resize 1024x -quality 65 a.jpg`
再把几十 KB 的 jpg 拉下来；**别直接传几百 KB 的原图**——PAN 在大流量下会断。

**BT-NAP 开机自启**：`deploy/rig-bt-nap.sh` + `rig-bt-nap.service`，
`setup-pi.sh` 会安装到 `/usr/local/sbin` 和 `/etc/systemd/system` 并 enable。
服务在 `bluetooth.service` / `NetworkManager.service` 之后重试 `nmcli connection up bt-nap`
最多 120 s，然后设置 discoverable/pairable；解决 NetworkManager autoconnect 早于
bluetoothd 就绪的问题（`bt-nap` 本身已是 `autoconnect yes`）。

⚠️ **WCCM-BT 页的"音频下行播放"只能用 `http://` 打开，不能用 `file://`。**
非安全上下文里 `navigator.mediaDevices` 直接不存在，列不出声卡也切不了输出。
其余页面仍然可以 `file://`，所以 kiosk 部署时若要用到出声功能，得走 `npm run preview` 的 http 地址。

---

## 3. ⚠️ 设计基准：1280×720（改布局前必读）

`src/App.tsx` 用 **固定设计画布** 方案：

```
scale = min(innerWidth / 1280, innerHeight / 720)
```

`.design-canvas` 固定 `1280 × 720`，用 `transform: translate(-50%,-50%) scale(scale)` 居中缩放。

**含义与约束：**

1. 所有 CSS 里的 px 都是"1280×720 画布内的像素"，不随窗口变化。
   任何 16:9 显示器（1280×720 / 1920×1080 / 2560×1440 / 4K）都会等比铺满，排布完全一致。
2. **改任何高度之前先算总账**：`顶栏 + main 内边距 + 各区块高度 + 间距` 必须 ≤ 720。
   超了就会裁切（页面本身禁止滚动，`body { overflow: hidden }`）。
3. 不要再加 `@media` 断点改布局 —— 那会破坏"锁定排布"的前提。
4. 不要用 `vw/vh` 单位做字号（会随真实视口漂移），一律用 px。
5. 当前垂直预算（720）：顶栏约 46 → main 内边距 8/10 → 各页区块按下面第 5 节。

---

## 4. 目录结构

```
src/
  App.tsx              固定画布 + 缩放 + Tab 路由
  main.tsx             入口
  styles.css           全站样式（约 2880 行，唯一的样式文件）
  assets/              实物图（PNG，带透明通道）
  domain/              业务状态机（纯 TS，无 React）
    types.ts           DoorId / Direction / BenchEvent / DoorSnapshot ...
    doors.ts           四门静态定义
    bench.ts           车窗台架状态机（按压/自动/限位/事件日志）
    swm.ts             方向盘模块真实 CAN FD 解码（0x46 → SWMSnapshot）
    sws.ts             拨杆开关状态机
    wdcm.ts            WDCM 双路 CAN 解码：BO 0x1A4（AnalogSensingResult / DeviceChargeLevel / LPAP / LPCD /
                       NfcDiscoveryDeviceCount / WDCFault）与 SHAKA 0x123 / 0x70（IntContlessDevDetails /
                       NFCPollingControlAck / PaaKSystemStatus）
    btaudio.ts         WCCM 蓝牙状态：只 ingest 模块上报、只发真帧；没报的字段留 null
    cdc.ts             CDC 协议唯一目录：帧编解码（22+len、CRC16-CCITT-FALSE）、最小 protobuf 读写、
                       payload 翻成一行英文/字段、报文编号表 `CDC`（接真协议时只改这张表）
    serial.ts          Web Serial 链路：选口/开关口、半帧拼接、按 CDC 表发帧、开箱三步握手
    audioout.ts        浏览器真实出声：枚举输出设备 / setSinkId 切路 / Zone↔声卡绑定（存 localStorage）
    cwcm.ts            CWCM/WCCM 的 LIN15 编解码唯一目录：0x26 打包、0x27 解析与零件号/序列号分块拼接
    channelConfig.ts   XL2 通道配置：页面→CH 端口映射（localStorage `hmi.xl2-channels.v1`）、/devices 查 UID、解析物理选择器 `<UID>/<port>`
    cwcmLink.ts        CWCM LIN 链路（BMCLI Web）：按 Config 选择器开主通道、充电开关（唤醒脉冲 / 70 ms 周期 / 0x3C 休眠）、Trace 快照
    windowLink.ts      Windows LIN 链路（BMCLI Web，模拟 DRDM 主节点）：9.6k/LIN 2.1/enhanced，周期 0x26 + 读 0x20、连上轮询 0x24 拼零件号、拨杆解码与背光状态
    canLink.ts         CAN 链路（BMCLI Web）：每路独立 store（swm/sws/wdcm/wdcm2）、按 Config 选择器 open/DELETE（带租约）、SSE 订阅原始帧、200 帧缓冲 + 200 ms 批量通知（另有 subscribeFrames 逐帧实时回调）
    dbc.ts             DBC 解析：BO_/SG_/VAL_，Intel/Motorola、有符号、factor/offset；mux、SG_MUL_VAL_、
                       CAN FD（VFrameFormat）、SIG_VALTYPE_ 都会进警告；坏行不静默丢
    dbcStore.ts        每页一份的 DBC：导入的存 localStorage（hmi.dbc.v1.<page>），没导入时加载 public/dbc/<page>.dbc
    ldf.ts             LDF 解析：Nodes/Signals/Diagnostic_signals/Frames/Diagnostic_frames/Schedule_tables，
                       Signal_encoding_types + Signal_representation 合并进信号（factor/offset/unit/枚举）；
                       未支持的段、坏行、引用不存在的信号都进警告；没写起始位的信号按顺序低位先行推断
    ldfStore.ts        每页一份的 LDF（window / cwcm）：key hmi.ldf.v1.<page>；CWCM 默认 public/ldf/cwcm.ldf
    fileStore.ts       DBC/LDF 共用的「运行时文件」载体：恢复/导入/默认文件/20MB 限制/字号超限提示
  ui/
    TopBar.tsx         Tab 定义 + Config 按钮 + 时钟（新增页面先改这里）
    ChannelConfigModal.tsx  XL2 通道配置弹窗（Config 按钮打开）：设备状态 / 每页通道下拉 / 保存后重连
    WindowPage.tsx     车窗页：订阅 windowLink，把真实拨杆状态（RL=Rockers1，RR=Rockers2）转成 DoorPanel 动作
    DoorPanel.tsx      单个车门（玻璃动画 + 2×2 遥测摇窗指示；无可控输入，FL/FR 显示 NO SIGNAL）
    DrdspPanel.tsx     Windows 右侧 DRDSP Switch Panel 卡片：连接 / 通道 / 零件号 / 拨杆 / 背光
    CarFigure.tsx      中央车辆俯视图（只是一个 <img> + 文字）
    SWMTesting.tsx     方向盘页
    SWSTesting.tsx     拨杆页
    CanTrace.tsx       共用的 CAN Trace（SWM / SWS / WDCM 两路）：显示 Config 通道 / 连接 / 原始帧 / Input DBC 与自检条
    TraceFileBar.tsx   Trace 头栏下的文件自检条（DBC/LDF 共用；`compact` = Windows 窄列形态）
    CWCMTesting.tsx    中央有线充电页（LIN Trace 头栏带 Input LDF）
    BTAudioTesting.tsx 蓝牙耳机音频页
    WDCMTesting.tsx    无线充电页（实物图 + 真实信号驱动的 NFC/FOD 动画 + Charging / Phone As Key 状态面板；底部并排 CAN 1 / CAN 2 两路 Trace 与独立 DBC 导入）
    EventLog.tsx       车窗页 LIN Trace：直接显示 windowLink 真实帧（TX 0x26 / RX 0x20 / 0x24 / SYS），头栏带 Input LDF，紧凑自检条
    Telemetry.tsx      车窗页右侧状态条
deploy/                台架部署脚本（Windows / 树莓派 kiosk）
public/dbc/            默认 DBC 投放口：swm.dbc / sws.dbc / wdcm.dbc（BO）/ wdcm2.dbc（SHAKA）（改完刷新即可，不用重新构建）
public/ldf/            默认 LDF 投放口：cwcm.ldf（BCMA LIN15）、window.ldf（DRDM/DRDSP LIN1，用户提供的 NCR23Q4 LDF）
```

---

## 5. 各页面布局骨架（1280×720 下的高度）

统一使用 `.swm-page` 这个类做页面纵向 flex 容器（**SWS/CWCM/WDCM 也复用它**，名字是历史遗留）：

```
.swm-page               纵向 flex，gap 8~10
  .swm-stage            实物图舞台，flex: 1 1 auto（吸收剩余高度）
  .swm-monitors         监控面板行，固定高度
  .sws-trace            报文面板，固定高度
```

| 页面 | stage | monitors | trace |
|---|---|---|---|
| SWM | 自适应 | 6 张卡单行，约 112 | 约 170 |
| SWS | 自适应（两列） | 每侧 1×3，约 112 | 约 170 |
| CWCM | 自适应 | 3 个面板，固定 112 | `.cwcm-trace` 约 170 |
| WCCM-BT | `.bta-radio` 固定 **216**（头栏一行 + 扫描/发现/已配对三栏）+ `.bta-zones` 固定 **148**（4 张 Zone 卡，每卡自带播放器） | —（没有 monitor 行） | **`flex: 1 1 auto`，剩约 300** |
| WDCM | 自适应（实物图 max-height 205） | 2 个面板，固定 112 | 约 170 |
| Window | `.stage` 网格（不是 `.swm-stage`） | — | 右侧 `.side` 列内 `.event-log` |

⚠️ Windows 页用的是 `.main` 两列网格（左 `.stage` + 右 `.side`），不要照搬 SWM 的骨架。
⚠️ WCCM-BT 页是唯一的例外：没有实物图，`.bta-radio` / `.bta-zones` 两段按内容固定死，
剩余高度让给 `.bta-trace`（`flex: 1 1 auto`），这样长时间测试的报文才有地方看。
当前总账 `216 + 148 + 272 + 2×9(gap) = 654`，正好等于 main 的内容高度，**再往上加高度就会裁**。

### CSS 命名与特异性陷阱

- 页面专属样式加前缀：`.cwcm-*`、`.sws-*`、`.swm-*`、`.door*`、`.car-*`。
- **坑**：`.swm-*` / `.sws-*` 规则在文件里位置更靠后，会在同特异性下覆盖前面的 `.cwcm-*` 规则。
  给某页做覆盖时请用双类选择器，例如 `.swm-monitors.cwcm-monitors`。
- 颜色变量在 `:root`；主强调色是青色（`#2fd5c3` / 相关青色变量），警告色琥珀，禁止色红。

---

## 6. 状态管理约定（很重要，踩过坑）

全站不用 Redux/Zustand，用"类 + useSyncExternalStore"的极简 store（见 `domain/bench.ts`）：

```ts
class BenchStore {
  private snapshot: BenchSnapshot = ...;
  subscribe = (fn: () => void) => { ... };      // 必须是箭头函数字段
  getSnapshot = () => this.snapshot;            // 必须是箭头函数字段
  private notify = () => {
    this.snapshot = { doors: [...], events: [...], _rev: ++this.rev }; // 必须新建对象
    this.listeners.forEach(fn => fn());
  };
}
```

两条铁律：

1. `subscribe` / `getSnapshot` **必须写成箭头函数类字段**。写成普通方法的话，
   通过 `useSyncExternalStore(store.subscribe, store.getSnapshot)` 传入后 `this` 会丢。
2. `notify()` 里**必须返回新对象引用**，否则 React 认为没变化，不重渲染。

---

## 7. 功能细节与业务语义

### Windows Testing（`domain/bench.ts` + `domain/windowLink.ts` + `ui/DrdspPanel.tsx`）

- **真实链路（2026-12-17）**：接的是后排开关面板 **DRDSP**（JLR 料号 `V8E2-14D340-CB`，实物只有
  两个摇窗拨杆 + 两条背光条），由 XL2 当主节点模拟 DRDM（默认 Config CH4 = `420E2E51E234/3`）。
- **实测协议与 LDF 不同**：LDF 写 LIN 1.3 / classic，但实物按 **enhanced checksum** 应答，用 1.3+classic
  会 `protocol-error`；`windowLink` 固定按 `9.6 kbps / lin_version 2.1 / checksum enhanced / pullup 1k /
  power off / mode master` 打开（参数集中在文件顶部常量）。
- 轮询调度：每 100 ms 发 `0x26 DRDSP_Req_A`（4 字节，`BacklightIntensity` + `DZMLocation=3 Rear Left` +
  `BacklightStatus` bit31）再读 `0x20 DRDSP_Res_A`（4 字节）；连上后额外轮询 `0x24 DRDSP_Res_B`
  直到 6 个块（块号在 byte4 bits0-2）收齐，拼成完整零件号（4 字节 ASCII/块，NUL 忽略）。
- 拨杆解码：`0x20` byte1 bits0-2 = `RockerSwitch1Req_a` → **RL（左拨杆=左后窗）**，
  bits3-5 = `RockerSwitch2Req_a` → **RR（右拨杆=右后窗）**；`0/Off, 1/Up, 2/Auto Up, 3/Down, 4/Auto Down`。
  `WindowPage` 只在该值变化时调用 `bench.press/release`；反向拨动先 `bench.stop()` 再按新方向；
  LIN 断开时停止后门运动。FL/FR 不在这两个拨杆上，页面显示 `NO SIGNAL`，**没有键盘/屏幕模拟输入**。
- 右侧卡片提供背光 ON/OFF 与 0–254 滑条（连上后下个周期生效），但 **2026-12-17 真机测试未通过，暂未解决（挂起）**：
  用户现象是「ON 能亮、OFF 关不掉、滑条拉 0 亮度无变化」。受控测试（XL2 直发 CH4）结论：
  - 断开连接约几秒后模块休眠，背光熄灭；断电冷启动无总线也保持熄灭 → 模块 LED 不是硬件常亮／不响应唤醒；
  - 只发 `0x20` 轮询、不发 `0x26`：背光保持熄灭；
  - 发 `0x26` + `0x20` 轮询时，测试过的 payload（`FE 30 00 00`、`80 30 00 00`、`FE 30 00 80`、`00 30 00 80`、
    `00 30 00 00`）全部亮着；纯 `0x26` 不发 `0x20` 时似乎不生效（模块可能未完成唤醒/未进入响应态）；
  - 仅发 25 帧全零 `0x30 DDSP_Req_B` 也未熄灭；`0x26` 帧的 checksum 已核对为 BMCLI 标准 enhanced
    （带 end-around carry，和模块 `0x20`/`0x24` 应答一致），模块 `0x20`/`0x24` 应答一直正常；
  - LDF 为 NCR23Q4，实物 ESIS 是 NCR26Q4（DRDSP_A 新增了 `PLockStatusLED`/`RDLockStatusLED` 等信号），
    怀疑实物固件/新版 LDF 的 `0x26` 位布局与旧 LDF 不一致，或背光由其他帧/引脚控制；
    全零 `0x26` 对照测试尚未拿到观察结果，后续换回该模块时优先确认这一步并设法拿到 NCR26Q4 LIN LDF。
  已用 `windowLink.ts` 固定按 LDF 编码（`encodeReq`），分析见上；暂无代码改动。
- 位置语义不变：`position` `0 = 全开`，`100 = 全关`；自动模式松手保持；自动中途反向拨动 = 停止当前自动再走新方向。
  位置是**由真实拨杆请求跟踪出来的**（DRDSP 不回报电机位置），页面 `Window Status` 卡片已写明。
- 右侧 `DRDSP Switch Panel` 卡片显示 Link / Channel / Part No / 两个拨杆当前请求 / 背光控制；
  `LIN Trace`（`ui/EventLog.tsx`）显示真实 `0x26` TX、`0x20` RX、`0x24` 块和系统事件（新帧置顶），
  顶部 `Input LDF` 默认载入 `public/ldf/window.ldf`（按页存 `hmi.ldf.v1.window`）。

### SWM / SWS

- 实物图热区用**百分比坐标**标定（相对图片宽高），不要写死 px。
- 状态机在 `domain/swm.ts` / `domain/sws.ts`，UI 只读快照。
- **SWM 已接真实 CAN FD（2026-12-17）**：Config 选 CH2（XL2 500K 仲裁 / 2M 数据），
  Trace `Connect` 时 `canLink.ts` 在 SSE open 后每 500 ms 发一帧 NM 保活，`Disconnect`/连接失败时停发；
  SWM 页用 `domain/swm.ts::decodeSwmFrame` 逐帧解 `0x46`
  （`EVC_SWM_PR1_M1_10ms`，64 字节，10 ms）驱动 6 个面板：`GSMDetentReq`→Gear/Lever、
  `DirectionIndSwitchPos2`→Turn Signal、`MainBeamSwitch_Safety`→High Beam/Flash、
  `WiperFrontCmd_Safety`→Front Wiper、`WiperRearCommand`→Rear Wiper、`FoglightRequest`→Fog Light；
  未连接/未收到帧/信号无效显示 `—`。实物图热区只显示光晕，不再模拟点击。
- **SWM 唤醒（实测，2026-12-17 已做成开关）**：模块休眠时 XL2 CH2 上完全无帧、发探测帧也无 ACK（`tec=127`）；
  往 `0x5D6 M1_CAN_NodeSWM_NM` 发 AUTOSAR NM 帧（`10 01 00 00 00 00 00 00`，byte0 CBV=0x10 active wakeup，
  byte1 source node id=0x01）后模块 <0.5 s 醒来，开始发 `0x46`（10 ms）、`0x3E0`/`0x3E1`（2 s）。
  HMI 的 SWM `Connect` = 打开 CH2 + 每 500 ms 发 NM（Trace 里能看到 TX `0x5D6`）+ 监听解码；
  `Disconnect` = 停发 NM + 断开 SSE + 释放通道。实测 Connect 后约 1 s 内 RX 增长、5 个开关面板从 `—` → `OFF`；
  Disconnect 后 RX/TX 冻结、通道自动关闭，等待数秒再监听 CH2 为 0 帧（模块已休眠）。
  P 档在 DBC 里没有对应信号（`GSMDetentReq` 只有 U1/U2/Stable/D1/D2）：用户 2026-12-17 已确认
  **P 档是硬线信号，不走 CAN**，所以 Gear 初始为 `—` 属正常，不需要补 P 档 CAN 信号。
- **SWM 面板延迟（2026-12-17，树莓派实测）**：BMCLI SSE 事件本身按 ~60-70 ms 突发批量送达
  （用 Python 订 `messages/stream` 实测到达间隔：平均 9.8 ms、大量 <1 ms 连发 + 每 ~65 ms 一次空档）；
  HMI 侧原来又叠加 100 ms 批处理 + `useEffect` 解码 + 整页（含 200 行 Trace）10 Hz 重渲染。
  已改为 `canLink.subscribeFrames` 逐帧回调里直接解码 `0x46`，值变化才触发一次小范围 React 更新；
  `SWMTesting` 只订阅 `status` 字符串，Trace 单独 200 ms 批量刷新 + `FrameRow` memo。
  面板最终延迟 ≈ BMCLI 突发到达延迟 + 一次 React 渲染，不要再把面板解码挂回 `link.frames` 批量刷新。
  快速拨动档杆时一帧 SSE 突发里会有多次 detent 变化：解码按顺序更新 `snapRef`，但 `setState` 用 rAF
  合并为每显示帧一次；`CanTrace` 整体 `memo`；闪烁动画不要再用 `filter: brightness`（树莓派软件渲染很贵）。
- **树莓派 vs 台式机流畅度（2026-12-17 实测结论）**：不是 XL2/CAN 链路或供电问题（`vcgencmd get_throttled=0x0`、
  1.5 GHz、56 °C、7.8 GB 内存充足）；CM4 4 核软件渲染下 renderer + gpu 常占 1 个核的 70%+，100 Hz SWM Trace
  每 200 ms 批量刷新仍要软件光栅化几十行等宽字符，台式机 GPU 合成没有这部分成本。已去掉常驻无限动画、关闭无障碍树、
  Trace 行加 `content-visibility: auto`、`FrameRow` memo；仍未改的无限动画只有 CWCM `warn-tag` 与 WDCM
  `nfc/fod` 涟漪（仅对应模块状态出现，后续若仍卡再改静态）。

#### XL2 通道配置（Config 按钮，2026-12-17 起）

- 顶栏右上角 `Config` 按钮（原 `SIM INPUT` chip 改的）打开 `ui/ChannelConfigModal.tsx`。
- 页面与总线映射在 `domain/channelConfig.ts` 的 `XL2_TARGETS`：Windows / CWCM = LIN，
  SWM / SWS / WDCM / WDCM CAN 2 = CAN；`XL2_CHANNELS` 固定 CH1/CH2 = CAN FD（端口 0/1）、CH3/CH4 = LIN（端口 2/3）。
- WDCM 需要两路 CAN 同时接入，因此有 `wdcm` 与 `wdcm2` 两个 target/key（`Xl2TargetKey`），
  Config 弹窗里合并成一个 `WDCM Testing` 框（左侧共用页面名与 `CAN FD ×2` chip，右侧上下两行 `CAN 1` / `CAN 2`
  选通道，视觉上是整体设置）；对应两个独立 `CanLinkStore` 与两份独立 DBC。
- localStorage 只存 CH 端口号（key `hmi.xl2-channels.v1`），默认
  `{window:3, swm:1, sws:0, cwcm:2, wdcm:0, wdcm2:1}`（Windows CH4 / CWCM CH3 / SWM CH2 / SWS CH1 /
  WDCM CAN1 CH1 + CAN2 CH2）；`sanitizeMap` 会把总线类型不符的值回退默认（老浏览器缺 `wdcm2` 时自动取默认 CH2）。
  旧浏览器里如果存过 `swm:0`，需要点 Config 把 SWM Testing 改到 CH2 才生效。
  Windows 与 CWCM 都是 LIN 主节点，需分配不同通道（默认已错开 CH4 / CH3）。
- 物理选择器由 `GET /api/v1/devices` 取当前 XL2 的 UID 后拼成 `<UID>/<port>`（当前
  `420E2E51E234`，CH3 = `420E2E51E234/2`）；换 XL2 或换 USB 口不用改配置。`/devices` 没识别到 XL2
  或 BMCLI 不可达时 `resolve()` 返回 null，页面显示 `XL2 not detected — check the USB connection`
  并禁用 Connect。`refreshDevice()` 会显示 product / SN / UID / FW（弹窗里的 Refresh）。
- 弹窗列出全部 4 个通道，总线类型不兼容的 `<option>` 直接 `disabled` 置灰（CAN 页只能选 CH1/CH2，
  LIN 页只能选 CH3/CH4）；每行右侧显示预览选择器。
- 只有 WCCM-BT Testing（USB 串口）不走 XL2，在弹窗底部文字说明；Windows 页现在走 XL2 LIN。
- 保存后只有**配置发生变化的页面**会被通知：若该页当前正在连接/已连接则断开并按新通道重连
  （未连接的页面不动，等用户点 Connect）；CWCM 原来在充电会在重连后恢复充电。

#### CAN 链路（2026-12-17 改版，`domain/canLink.ts` + `ui/CanTrace.tsx`）

- SWM / SWS / WDCM / WDCM CAN 2 **各有一份独立的 `CanLinkStore`**（`getCanLink(page)`，`page` 为
  `swm | sws | wdcm | wdcm2`），互不共享订阅；WDCM 页把两路同时展示并各自 Connect/Disconnect，
  通道由各页在 Config 里独立选择（WDCM 默认 CH1+CH2）。
- 点击 Connect：`channelConfig.ensureDevice()` → `resolve(page)` 得物理选择器 → 先 `GET /channels`
  看是否已有 `open && bus==='can'` 的同选择器通道，没有就 `POST /channels`：
  `{channel, mode:'normal', nominal_bitrate:'500K', termination:'120'}`（**CAN 仲裁波特率参数名是
  `nominal_bitrate`，`bitrate` 只用于 LIN**）→ SSE `/messages/stream?channel=<selector>&from=now`。
- 通道租约（引用计数，模块级 `leases`）：多个页面共用同一物理通道只开一次；只有当通道是页面自己
  打开的（`owned=true`）且最后一个使用它的页面断开时才 DELETE；本来就由 BMCLI/命令行打开的通道断开时不删。
- 断开/SSE 断开后保留已收行与计数（Clear 只清行）；Config 保存后已连接的页面自动断开重连。
- Trace 头栏只显示 Config 选中的通道标签（`XL2 CH1 (CAN FD)`，title 是物理选择器），
  **不再有通道下拉和 Refresh**；没连上/没数据时按原因显示提示（未检测到 XL2 / 未连接 / 等待帧），
  **不造数据、不自动连接**。
- 只显示真实帧：时戳（本地到达）、方向、ID、DLC、数据。
- BMCLI 的 SSE 客户端上限是 8 条，泄漏会报 `sse_limit`；调试后可用 `bmcli web stop/start` 清干净。

#### DBC 导入（每页一份，2026-11-27）

- SWM / SWS / WDCM / WDCM CAN 2 用的不是同一份 DBC，所以**按页独立**：Trace 头栏最右 `Input DBC`，
  导入的文件按 key 存 localStorage（`hmi.dbc.v1.<page>`，WDCM 第二路为 `hmi.dbc.v1.wdcm2`），互不串。
- 没导入过 → 尝试 `public/dbc/<page>.dbc`（WDCM 两路分别为 `wdcm.dbc` / `wdcm2.dbc`）；没有就显示 `No DBC`（不点亮任何键）。
- 自检条在 Trace 头栏下方：文件名 / N msg / M sig / 警告数；点警告展开逐条（中文诊断）。
  坏行、VAL_ 引用不存在的报文/信号、mux、SG_MUL_VAL_、SIG_VALTYPE_ 都会列出来；CAN FD 已支持解码，不再告警。
- 解析在 `domain/dbc.ts`，只承诺 DBC 的标准子集；不认识的段跳过，但**不允许静默丢弃定义**。
  `decodeSignal` / `signalValue` 支持 Intel/Motorola、有符号、factor/offset，64 字节 FD 的 `data` hex 串用
  `parseHexBytes` 转字节数组（`CanFrame.data` 是连续 hex）。
- 导入失败（0 条 BO_）时保留上一份能用的 DBC，只把失败原因显示出来。
- 信号 → 键的映射表**仍写在代码里**（只在加信号/改语义时动，DBC 换版不需要改代码）。
- **SWM / WDCM 已完成 Stage 2**：默认 `public/dbc/swm.dbc` 已放入，`domain/swm.ts` 把 `0x46` 解码成快照驱动 6 面板，
  实机验证 `swm.dbc (default) 25 msg · 1926 sig`、RX 帧能点亮 OFF 等状态；WDCM 两份默认 DBC 为
  `public/dbc/wdcm.dbc`（BO / Classic，`0x1A4`）与 `public/dbc/wdcm2.dbc`（SHAKA / CAN FD，`0x123`/`0x70`），
  解码在 `domain/wdcm.ts`（实机验证 CAN 1 `wdcm.dbc (default) 14 msg · 41 sig`；CAN 2 台架暂未收到帧）；SWS 仍待接。

#### LDF 导入（LIN 两页：Windows / CWCM，2026-11-27）

- Windows 页（`ui/EventLog.tsx`）与 CWCM 页（`ui/CWCMTesting.tsx`）的 LIN Trace 头栏都有 `Input LDF`，
  按页存 localStorage（`hmi.ldf.v1.window` / `hmi.ldf.v1.cwcm`），互不串。
- **默认 LDF**：CWCM = `public/ldf/cwcm.ldf`（BCMA_A_LIN15），Windows = `public/ldf/window.ldf`
  （用户提供的 DRDM/DRDSP LIN1 NCR23Q4 LDF，只随包发布，不写进代码）。
  没导入过就显示它，自检条标 `(default)`；导入过的优先，清掉 localStorage 就回到默认。
- 自检条与 DBC 共用：`domain/fileStore.ts` 管文件生命周期，`ui/TraceFileBar.tsx` 管显示
  （CWCM 用常规形态、Windows 右侧窄列用 `compact` 形态）。载入后报 `N frames · M signals` + 警告数。
- 解析在 `domain/ldf.ts`：Nodes / Signals / **Diagnostic_signals**（只有 名称,位数,初始值）/
  Frames / Diagnostic_frames（0x3C/0x3D）/ Schedule_tables / Signal_encoding_types + Signal_representation
  （factor/offset/unit/枚举合并进信号）。帧内没写起始位的信号按出现顺序低位先行推断。
- 警告只报真正的问题：引用了不存在的信号/编码、重复定义、信号超出帧长、未出现在任何帧中的信号（汇总一条）、
  文件里出现的不支持段（Event_triggered / Sporadic / Composite）。`cwcm.ldf` 正常只报 1 条：
  16 个 `Diag*_L15` 信号不参与任何帧（LDF 原样如此，不是解析问题）。
- 导入失败（0 帧）保留上一份能用的 LDF，只显示失败原因；默认文件解析失败静默保持 `No LDF`。
- **LDF 目前只载入不参与编解码**：CWCM 的 0x26/0x27 仍按 `domain/cwcm.ts` 固定布局，
  Windows 的 0x26/0x20/0x24 仍按 `domain/windowLink.ts` 固定布局（LDF 写 1.3/classic 与实际不符，
  字段位置已验证）；LDF 只做描述文件载入与自检，行内解码展开是后续阶段。

### CWCM（`ui/CWCMTesting.tsx` + `domain/cwcm.ts` + `domain/cwcmLink.ts`）

> **这一页也没有模拟了（2026-11-26）**：所有控件都往真实 LIN15 发帧，
> 所有回显都来自模块的 0x27 应答；没连上/没收到就显示 `—`。
> 原来的 `External / Internal / Actual Power Level` 三张卡**全部删除** ——
> 它们不在 LIN15 的信号表里（ESIS 里没有），是早期凭空造的模拟量。

链路：浏览器 → `http://127.0.0.1:8080/api/v1`（BMCLI Web，Vite 已配 `/api` 代理）→ BMCLI 守护进程 → XL2 → LIN15。

- **WCCM 是从节点，主节点由台架当**（LDF 里 0x26/0x27 的 publisher 是 BCMA）。
  `cwcmLink.connect()` 用 `mode: 'master'` 开 `cwcm-lin` 通道，参数
  `19200 / lin_version 2.1 / checksum enhanced / pullup 1k / power off`。
  `power:'off'` 是为了不给台架 12 V 反灌；真需要供电再改。
- **两帧都是 enhanced 校验和**（LIN 2.1 网络，Virtual_EVAC 才是 1.3 老节点）。
- **充电 = 有通讯**（用户 2026-11-26 定的语义）：头栏右上是**「充电」ON/OFF 拨动开关**（先「连接」通道才可用）。
  ON = 主节点先发 `sync-break` 唤醒脉冲，等 150 ms 后按 70 ms 调度 0x26/0x27，WCCM 被唤醒即开始充电；
  OFF = 停周期、发一帧 **0x3C MasterReq 休眠**（`00×8`，**classic 校验和**），页面状态变 SLEEP。
  **每次 ON 都发唤醒脉冲**，不只在本地发过 0x3C 时发 —— LIN 从节点在总线静默后会自动休眠。
  **没有别的"充电状态"来源**，别再加开关/定时器造状态。
- **休眠/唤醒的优先级最高**（2026-11-26 与需求对齐）：休眠 —— 命令 0x3C **或**总线静默约 4 s
  自动休眠 —— 一律 **充电停 + LED 灭**；唤醒回到"正常逻辑"（端口与 LED 重新由 0x26 决定）。
- **正常逻辑（0x26 的组合规则）**：端口使能 = `!(LimitedPowerMode=1 || ElPowerStatus=ShutDown)`；
  端口关断时模块**强制 LED 0%**（背光信号被忽略）；**没有 LIN 就没有唤醒**——模块不进工作态，
  充电停、LED 灭（2026-11-27 用户确认；2026-04-28 流程图里"无 LIN 亮 100%"那支已被休眠策略覆盖，
  别再按它实现）。
  端口开着时再按 `BacklightStatus`：0 → LED 0%；1 → 按 `BacklightIntensity` 出 0–100%。
  **`BacklightIntensity=255` = Error Status，模块不下发 PWM**，LED 保持上一档有效亮度
  （供应商 LED 背光逻辑图，2026-04-28 邮件附件；页面用 `lastPwmIntensity` 复现，
  亮度读数与 Trace 里标 `Fault(255) · 未下发 PWM`）。
  页面上的 USB 口 LED 就按这条规则渲染（`CWCMTesting.tsx` 的 `ledLevel`），不另造状态。
- **断开通道**：若正在充电，先等 250 ms 让在途的 0x26/0x27 收敛（否则晚到帧会把刚睡下的模块又吵醒），
  发一帧 0x3C 再 DELETE 通道。OFF 的休眠帧发出前也走同样的收敛等待；期间若又拨回 ON，这次 OFF 作废。
- 周期 = **70 ms**：`Normal_L5` 是 7 个 10 ms 槽（0x21–0x27），台架只做 WCCM 这两帧，
  按 0x27 的槽位节拍发。读数用同步 master-read（0x27，200 ms 超时），
  连丢 3 帧后降速到 500 ms 重试，恢复后自动回到 70 ms。
- **0x26 `WCCM_L15_Req_A`**（台架→WCCM，8 字节）：按 LDF 起始位小端拼位 ——
  `LimitedPowerMode@30`(1) / `BacklightStatus@31`(1) / `SPBBatVolt@32`(8) /
  `PBBatVolt@40`(8) / `BacklightIntensity@48`(8) / `PowerMode_LIN@56`(5) / `ElPowerStatus@61`(2)。
  台架默认发 `FF FF FF BF 8C 8C FE 80`（**背光 ON · 100%**，2026-11-27 定：拨「充电」ON 就能看到
  模块 LED 亮；`defaultReqState()` 里 `backlightStatus: 1 / backlightIntensity: 254`）。LDF 的
  `initial_data` 是 `FF FF FF 3F 8C 8C 00 80`（背光 OFF/0%），只当帧布局基准，不是台架默认值。
  未用位补 1，PB/SPB 140 = 14.0 V，PowerMode_LIN 0 = KeyOut。**台架必须自己供 PB/SPB/PowerMode**，
  ESIS 里这三项是 BCMA 发布的。
- **0x27 `WCCM_L15_Res_A`**（WCCM→台架，8 字节）：`WCCMPartNo@0`(16 ASCII) /
  `WCCMSerialNo@16`(16) / `WCCMPartNoBlkNo@32`(4，0–11) / `WCCMSerialNoBlkNo@36`(3，0–7) /
  `ErrRespWCCM@39`(1)。**零件号要拼 12 帧 × 2 字符 = 24 字符，序列号 8 帧 × 2 = 16 字符**，
  按 blkNo 归位、缺块留空；`errResp` 非 0 时标红。拼接逻辑在 `ingestWccmRes()`。
- 控件（全部 disabled 直到通道 open + 周期在跑）：
  | 控件 | 信号 | 取值 |
  |---|---|---|
  | `EIPowerStatus` | `ElPowerStatus` | 0 KeepActive / 1 WarningLowBatteryVolt / 2 ShutDown / 3 NotUsed |
  | `LimitedPowerMode` | 同名 | False / True |
  | 背光开关 | `BacklightStatus` | 0 OFF / 1 ON |
  | 背光滑条 | `BacklightIntensity` | 0–254（×0.3937 %），**255 = Fault Condition Present → Error Status，模块不下发 PWM、LED 停在上一档** |
- 头栏状态胶囊：`LIN 已连接 / 连接中… / 连接失败 / LIN 未连接`，失败原因只放在 `title`
  和 Trace 里（完整文本太长，会撑破头栏）。
- **通道来自 Config（2026-12-17 起）**：`connect()` 先 `channelConfig.ensureDevice()`，再用
  `channelConfig.resolve('cwcm')` 取物理选择器（`<XL2 UID>/<port>`，默认 CH3 = `420E2E51E234/2`），
  直接 `POST /channels` 打开（不再查 `GET /bench`，也不再使用逻辑网名 `cwcm-lin`；`WCCM_CHANNEL` 常量已删）。
  头栏胶囊 title 与 Trace 里显示 `XL2 CH3 (LIN) (420E2E51E234/2)`，换通道只需改 Config。
- **打开失败最常见的原因**：XL2 未检测到 / BMCLI 不可达（`resolve()` 失败时状态 `error`，
  Trace 里写「打开失败：…」）；`POST /channels` 仍只认物理选择器（传逻辑网名会回
  `channel_not_found`，`openErrorMessage()` 负责翻成中文）。
- **Config 保存后自动重连**：`applyConfigChange()` 在通道 open/connecting 时先 `disconnect()`
  （按老选择器收尾，充电中照旧先发 0x3C 再 DELETE）再按新选择器 `connect()`；原本在充电会恢复充电。
- **XL2 掉枚举的识别（2026-12-14 实测）**：USB 重新枚举后 `channel enumerate` 的
  `real_devices` 变 0，此时 LIN `master-write` 仍返回 `accepted:1 / errors:0`（异步 publish 不校验硬件），
  `master-read` 永远超时，`GET /channels` 甚至会挂死。**判断设备在不在只能看 `real_devices`**，
  别被写帧的 accepted 骗了。daemon 卡死时 `bmcli web stop` 会报 `Daemon IPC failed: WSA 10060`，
  需要 force-kill daemon 后从仓库目录重启（web 的 `history_events` 会归零，属正常）。
- **模块接插件松动**：现象是唤醒/0x26/0x27 全静默但 `real_devices` 正常、12 V 与 LIN 电平都量得到；
  重新插拔接插件即恢复（2026-12-14 用户实测）。排障顺序：先看 `real_devices` → 再看接插件 → 最后才疑参数。
- **master-read 的返回体已实测**（2026-11-26，对虚拟 LIN 通道跑通）：
  `{"status":"ok","result":{"channel":1,"accepted":1,"received":1,"errors":0,"data":"0000000000000000"}}`，
  帧数据在 `result.data`（无空格十六进制串）。`extractFrameData()` 已按此收窄，只读 `result.data`；
  `data` 缺失/为空时走"无数据返回（模块未应答）"分支。虚拟通道上 `sync-break` 会回
  503 `lin_transfer_failed / host-timeout`（Trace 里翻成「模块未应答（LIN 主机超时）」继续跑），
  XL2 已到货（2026-12-17），CWCM 真机 LIN 联调已通过；上述虚拟通道返回为历史验证记录。
- Trace 与 WCCM-BT 页同款（`.bta-frames` 复用）：`TX` 下发 / `RX` 模块应答 / `未应答` 计数，
  右上角还有丢帧数；清空按钮不清计数。**新帧置顶**（2026-12-01，`push()` 里 `[新帧, ...旧帧]`，
  与 WCCM-BT 页一致）—— Trace 不自动滚动，最新一行必须始终在视野里；要改回追加顺序先问用户。
- **重连是新会话**（2026-12-01）：`connect()` 成功时重置 `tx/rx/misses` 与零件号/序列号/`errResp`，
  避免换模块后还挂着上一次的读数；连接途中点「断开」由 `connectGen` 作废那次 POST，
  返回后自动 DELETE 刚开的通道（仅当状态仍是 `idle`/`error`，不误删更新的连接）。
- 头栏右端多一个 `Input LDF`（2026-11-27）：默认加载 `public/ldf/cwcm.ldf`，导入的按页存 localStorage；
  载入后头栏下方自检条报 `17 frames · 97 signals`。**只载入不解码**，0x26/0x27 的收发与布局完全不变。

USB 输出口：下方中间 3 个 + 右下 1 个，共 4 个，**不可单独控制**。页面上的高亮就是插座 LED：
**常亮、不呼吸**，亮度（`opacity`）跟随 `BacklightIntensity`，`BacklightStatus=0`、端口被 0x26 关断
或休眠时熄灭 —— 与模块实际 LED 行为一致，别再加动画或只按"通讯中"点亮。
四个口的百分比坐标见 `CWCMTesting.tsx` 里的 `USB_PORTS` 常量（按原图 1362×641 像素标定的）。

### WCCM-BT（`ui/BTAudioTesting.tsx` + `domain/btaudio.ts` + `domain/serial.ts`）

> **这一页已经没有模拟了（2026-11-24 用户明确要求删干净）**：
> 每个按钮只做一件事 —— 往串口发一帧；页面上所有状态都等模块上报才改；
> 模块没报的字段一律显示 `—`。没连 COM 时所有开关都是灰的。
> **不要为了"演示好看"再加假设备、假定时器、假电量**——用户就是被这些假数据搞糊涂的。

- 4 条 UAC 音轨 = 4 个 Zone（Req01579573 的通道映射）：
  Ch0 副驾 `PASSENGER`(0x04) / Ch1 右后 `REAR_RIGHT`(0x06) / Ch2 左后 `REAR_LEFT`(0x05) / Ch3 主驾 `DRIVER`(0x07)。
  设备在 Zone 里的归属**只认模块的 `NotifyBTDeviceAttach`(0x0040)**，`zone_id → Ch` 映射在
  `btaudio.ts` 的 `CH_BY_ZONE_ID`。
- **Ch3 主驾在本台架上允许挂载** —— 需求原文写明首个量产版本不含 Driver，但台架按用户要求放开四个 Zone，
  别自作主张改回"拒绝"。
- 状态**全部**来自模块：`0x2004/0x2006` 蓝牙开关、`0x0010` 扫描状态、`0x0016` 发现设备（名字/类型/RSSI）、
  `0x0020` 设备状态、`0x0040` 挂载、`0x3018` 已配对列表、`0x2026` 音量/静音、`0x2016` 播放状态、
  `0x2050` 电量、`0x2064` 延迟、`0x2036` ANC、`0x2046` 限幅器。
- **拿到 `0x3018` 的 id 列表后会自动逐个查属性**（照上位机做法）：`0x3015`→`0x3016`（名字/类型/RSSI/状态）、
  `0x1013`→`0x1014`（Zone）、`0x2023`→`0x2024`（音量/静音）、`0x2047`→`0x2048`（电量）、
  `0x2061`→`0x2062`（延迟）。不查的话重连后只剩 `设备 1` 这种名字。
  它们和 `0x2050/0x2064/0x2026` 这些 Notify 是同一批字段的两个来源，Notify 优先、查询用来打底。
- **动作回执必须显示出来**：`0x0012/0x0014/0x0022/0x0032/0x0034/0x0042/0x0044/0x2002/0x2022/0x2032/0x2042`
  都会把模块的 return_value 原样写进扫描区的提示行。真实模块**蓝牙关着时扫描会回 REJECTED(2)**
  （2026-11-24 上位机日志第一条就是），蓝牙显示 OFF 时「开始扫描」直接禁用，避免"点了没反应"。
- **头栏第一行已删（2026-11-27 用户要求）**：模块名 / ANC / Limiter / Sync Time / Read State / BT Enable
  全部拿掉，"这一行意义不大"。对应的协议动作（`0x2001` 使能、`0x2051` 对时、`0x2003`+`0x3017` 读状态、
  `0x2031`/`0x2041` ANC/Limiter）在 `domain/btaudio.ts` 里**仍保留**（控制台/后续可复用），但页面不再暴露；
  蓝牙 OFF 时提示改成"去上位机使能"。头栏现在只剩一行 `Output … Module …`（`.bta-head-route`）。
- 动作（页面剩下的）：
  | UI | 发的帧 |
  |---|---|
  | 开始扫描 / 取消扫描 | `0x0011`（空 payload）/ `0x0013` |
  | 配对 / 连接 / 断开 / 取消配对 | `0x0021` / `0x0031` / `0x0033` / `0x0043`，payload `field1=btdevice_id` |
  | 挂载下拉 | `0x0041`，`field1=btdevice_id, field2=zone_id` |
  | 音量滑条 | `0x2021`，`field1=id, field2=3(SET), field3=level`；0–60（`VOLUME_MAX`） |
  | 静音按钮 | `0x2021`，op 4=MUTE / 5=UNMUTE |
- 按钮高亮/回显**一律以模块上报为准**，不要用点击时的本地值乐观更新 —— 比如配对了之后
  仍显示旧状态，直到 `0x0022`/`0x0020` 回来。
- 挂载是**手动的**（已配对列表右侧的下拉），连上设备后不会自动 attach；`CONNECTED` 只表示"已连接"，
  不代表已挂载。协议里 Attach 由 CCCM 发起（Comment00432042），这里就是 CCCM 侧。
- 播放控制 `PLAY1/PAUSE2/STOP3/NEXT4/PREV5`（`0x2016`）**只能从耳机侧上报**，模块不接受 CCCM 直接发，
  所以页面上没有这些按钮，只等耳机真的按了才在 Trace 里出现。
- ANC / 限幅器是**全局**的，报文 `btdevice_id` 固定 0x00；开机默认 ANC ON、Limiter ON（Req01523128 / Req01523141）。
- 报文编号集中在 `domain/cdc.ts` 的 `CDC` 常量表，**接真协议时只改这张表，UI 不动**。
  编号已逐条核对过 SSRD 报文表；其中 **ANC(0x2031~0x2036) / Limiter(0x2041~0x2046) 这一族供应商上位机没有实现**
  （`messageinfo.json` 里查不到），实物联调时要重点验证这 6 条。
- 断链（`serialLink` 变回非 open）会调 `bta.reset()`：清设备/开关状态，**保留 Trace 里的帧**
  （方便看最后几帧到底发生了什么）。

#### 音频下行播放（`domain/audioout.ts`，**没有独立的播放卡**）

这是全站**唯一真出声**的地方。**四条独立音轨**，每条 Zone 卡自带一个播放器：
自己的 `<audio>`、自己的文件、自己的声卡、自己的播放头，四路可同时放不同内容。链路：

```
本地音频文件 → <audio>(每路一个) → setSinkId() 绑定的那一路 Windows 输出
             → WCCM 的 UAC 通道 → 蓝牙耳机
```

- **音源只做本地文件**，用户明确不要内置测试音；文件用 `<input type=file>` + `URL.createObjectURL`，
  只在内存里，不上传也不落地。
- **Zone↔声卡绑定**是这页的核心价值：每张 Zone 卡底部一个声卡下拉，绑定关系存
  `localStorage` 的 `bta.zoneSink.v1`；绑定后**立刻生效**到那一条音轨，
  选文件、播放、暂停、拖动进度都只影响这一路，四路互不干扰。
- **播放门控**：这一路没绑声卡时，播放按钮 `disabled`，防止声音从电脑默认输出跑出来。
- **声卡下拉按 USB 身份分组**（`groupSinks`）：串口口报的 VID:PID（模块是复合设备，CDC 与 UAC 共用）
  与声卡名括号里的 `(hhhh:hhhh)` 一致才算「WCCM 输出（USB xxxx:xxxx）」，其余归「其他输出」；
  `默认 - ` / `通信 - ` 是 Chrome 给默认/通信角色复制的同一端点，按标签前缀过滤掉。
  这个号只是**标签**不是门禁：连不上或号变了就退化成「USB 输出」组（带 USB 号的全算），
  再不行退回「系统输出」平铺 —— 任何情况下都不能把真实端点藏掉。
  之前绑过但现在不存在的设备会以 `已绑：…` 留一行，方便看出哪路声卡掉了。
- 三个前提，缺一个就不出声，UI 必须把话说清楚：
  1. 只能 `http://` 打开（`file://` 下 `navigator.mediaDevices` 直接不存在）；
  2. 要**一次性麦克风授权**才拿得到 deviceId/label，未授权时列表里全是空名 —— 所以有「授权」按钮；
  3. 上位机或 Windows 独占模式可能占住 UAC 端点，`setSinkId` 会 `AbortError`。
- `canRoute` 门控：没拿到真实 deviceId 时，所有跟输出有关的控件一律 `disabled`，
  不能让人以为按了有用。
- **音频路由信息只在头栏出现一次**：`输出 N 路 [授权] [刷新] <状态>`。
  `授权` 只在未授权时出现；状态行 `bta-audio-state` 最长 560px（超了省略，完整文本放 `title`），
  文案要短，错误提示一律翻成白话，别只甩 `DOMException.name`。
- 原来那张 `Audio Downlink` 监控卡（四路绑定一览）和 `Module Report` 卡**已删除**：
  绑定/播放状态每张 Zone 卡自己就显示，重复。
- 头栏现在**只有一行**（`.bta-head-route`：输出路由 + 模块链路）。原来的第一行（模块名/ANC/Limiter/
  Sync/Read/BT Enable）已按用户要求整行删除，`.bta-head-main` / `.bta-globals` / `.bta-gsel` 样式一并清掉。
- ⚠️ 四路真实出声跟 CDC 报文**没有任何关系**：这一路能不能响只看「有没有文件 + 绑没绑声卡」，
  模块上有没有设备挂在这一路是另一回事。别把 `audioOut` 的状态接到 `bta` 上，反之亦然。
- 耳机上报条（`.bta-inject-strip`）和它的快捷键（`Space` / `[` `]` / `P` `N`）**已随模拟一起删除**。
  那套是"伪造耳机侧的 CDC 事件"，跟真实模块的收发混在一起分不清。

#### 真实模块链路（`domain/cdc.ts` + `domain/serial.ts`，Web Serial）

头栏右端：`模块 <状态> [连接]`。点「连接」弹浏览器串口选择框，选 WCCM 那个 COM。

- **只能 `http://localhost`**（安全上下文里才有 `navigator.serial`），浏览器用 Edge / Chrome；
  用局域网 IP 打开时 `navigator.serial` 直接不存在。
- **串口是独占的**：供应商上位机开着的时候打不开，先关上位机。打不开时状态行直接写原因。
- 帧结构 `A1 FF | seq | 00 | pt | msgId(2 LE) | mt | n1(1) | n2(1) | len(2 LE) | payload | crc | D0 FF`，
  总长 22+len，CRC16-CCITT-FALSE 覆盖 seq→payload 末尾。**已用 2026-11-24 的真实串口日志逐字节验证**
  （29 帧全过，重编码与日志逐字节一致）—— 改 `cdc.ts` 必须重跑这个比对，别只看代码。
- 发帧 seq 从 3 起奇数递增（3,5,7…），模块回偶数；n1/n2 上位机全程写 1/1，照抄。
- **pt 有历史包袱**：0x2001/0x2003 实机是 pt=1（规范写 3）、0x3017 是 4、0x2051 是 3，
  模块都收 —— `CDC` 表已按实机改，别再"按规范纠正"回去。
- 连上自动三步握手（照抄上位机）：`0x2051` 对时 → `0x2003` 读蓝牙状态 → `0x3017` 读已配对列表。
- Trace 只有一路：真实串口的全部收发，`TX` = 下发、`RX` = 模块上报，右上角是 `TX n / RX n` 计数
  和丢弃字节数（`decodeFrames` 撞到对不上的字节会前移重同步并计数）。
- **页面上每个控件现在都发真帧**（清单见上面那张表），所有回显都来自真实上报。

### WDCM

实物图已接入（`src/assets/wdcm.png`，1362×697，透视校正后的正俯视图）。
渲染尺寸由 `.wdcm-img-wrap { max-height }` 控制，当前 **401×205**；
用户连续否过 336 / 282 / 240 三档，方向是"实物图越小、卡片越突出"，别随意调大。

状态显示全部由真实 CAN 解码驱动（`domain/wdcm.ts`；未连接 / 未收到帧 / 信号不在定义内显示 `—`，不做模拟）：

- **CAN 1 / BO（Classic CAN 500K，默认 `public/dbc/wdcm.dbc`）**：WDCM 发 `0x1A4 WDCM_PR_GW_1`（120 ms）
  - `AnalogSensingResult` → Charging · Device（0 No Device / 1 NFC Card / 2 Phone / 3 Unknown）
  - `DeviceChargeLevel` → Charging · Charge（0 Not Charging / 1 Charging / 2 Fully Charged / 3 Undefined）
  - `WDCFault` → Charging · Fault（0 No Fault / 1 High Temp / 2 Foreign Object / 3 Undefined）
  - 顶部 **NFC** 徽章 = `LPCDDeviceDetected === true || AnalogSensingResult === NFC Card || NfcDiscoveryDeviceCount > 0`
  - 顶部 **FOD** 徽章 = `WDCFault === Foreign Object`
  - 台架实测（2026-12-18）：CH1 周期发 BO 网 GWM NM `0x59E`（`10 01 00 00 00 00 00 00`）可唤醒模块并收到 `0x1A4`
    （台架数据 `00 00 00 00 00 00 00 00`），页面显示 `IDLE / NO DEVICE / NOT CHARGING / NO FAULT`
- **CAN 2 / SHAKA（CAN FD 500K/2M，默认 `public/dbc/wdcm2.dbc`）**：`0x123 EVC_WDCM_SP1_SH`（WDCM 发）
  与 `0x70 EVC_PKCM_PR1_SK_20ms`（PKCM 发）
  - `PaaKSystemStatus` → Phone As Key · Status（Unknown / Unpaired / Pairing / Paired / Standby / Blocked / Secure）
  - `IntContlessDevDetails` → Phone As Key · Handshake（No Device / Connected / Resetting）
  - `NFCPollingControlAck` → Phone As Key · NFC Poll（Polling Off / Polling LPCD / Pairing / Authorisation / Transport Auth）
  - 台架现状：CH2 打开后暂未收到任何帧（台架无 PKCM，SHAKA 唤醒条件未满足），三行保持 `—`
- **舞台右侧控制区**（`.wdcm-side`，绝对定位在 `.wdcm-stage` 右侧，与居中标题/实物图不重叠）：
  - 上方 `TEST` ON/OFF：ON 时对已连接的两路 CAN 各每 500 ms 发 NM `0x59E`（`10 01 00 00 00 00 00 00`，
    CAN 1 = BO GWM NM，CAN 2 = SHAKA BCMA NM）；某路未连接则该路不发，连接后自动开始
  - 下方 `Configuration Area` 面板（`.wdcm-config`，标题 + 3 个 `.wdcm-config-select` 下拉，选值即改周期帧内容）：
    - `PowerMode`：选项来自 `VAL_ 180 PowerMode`（KeyOut / KeyRecentlyOut / KeyApproved_0 /
      PostAccessory_0 / Accessory_1 / PostIgnition_1 / IgnitionOn_2 / Running_2 / Crank_3），默认 `KeyOut`；
      CAN 1 连接期间按 40 ms 周期发 `0xB4 EVC_BCMA_PR06_BO_40`（**DBC `BO_ 180` 是十进制 = `0xB4`**，
      PowerMode = Motorola 20|5，占 byte2 低 5 位，如 IgnitionOn_2 发 `00 00 06 00 00 00 00 00`；
      `encodeWdcmPowerModeFrame` / `POWER_MODE_OPTIONS`，常量 `WDCM_POWER_MODE_ID = '0xB4'`）
    - `KeyScanImminent`：选项来自 `VAL_ 1019`（0 No key scan, charging pads on / 1 Key scan imminent, turn off charging pads），
      默认 0；CAN 1 连接期间按 1000 ms 周期发 `0x3FB Virtual_RFA_PR_GW_1`（`BO_ 1019` 十进制 = `0x3FB`，
      Motorola 48|1 → byte6 bit0，1 发 `00 00 00 00 00 00 01 00`；`encodeKeyScanImminentFrame` / `KEY_SCAN_IMMINENT_OPTIONS`）
    - `SOTAPrepRequest`：选项来自 `VAL_ 160`（0 Not required / completed / 1 Request for SOTA install /
      2 SOTA installation in progress / 3 SOTA installation in progress- HV system active），默认 0；
      CAN 2 连接期间按 40 ms 周期发 `0x0A0 EVC_BCMA_PR1_SK_40ms`（`BO_ 160` 十进制 = `0x0A0`，CAN FD **64 字节**，
      Motorola 73|2 → byte9 bit1..0，其余字节填 0；`encodeSotaPrepFrame` / `SOTA_PREP_OPTIONS`）
  - 发送走 `canLink.ts` 的 `postCanFrame`（单次失败静默），顺序 `setTimeout` 保证上一拍完成再排下一拍；
    三个信号均为连接即开始发送、断开自动停止，改下拉值会立即用新值重排周期帧
  - 真机实测（2026-12-18）：CAN 1 Trace 有 TX `0x0B4`（`00 00 06 00 00 00 00 00`）、TX `0x3FB`、TX `0x59E` 与 RX `0x1A4`；
    CAN 2 Trace 有 TX `0x0A0`（DLC 64 字节、byte9=01）与 TX `0x59E`，仍无 RX
- 页面上已**没有**手动模拟控件：顶部两个 NFC/FOD 状态由 `<button>` 改为只读 `<div>`，
  原 `25W / 15W / 5W / OFF` 档位与 `PENDING / SUCCEEDED / FAILED` 循环点击已删除。
- **NFC 动画**：由 NFC 为 true 驱动，卡片落到线圈圆盘中央并保持，配循环扩散涟漪 + 青色底光呼吸。
  线圈热区常量 `COIL = { left:41.5, top:58.8, width:39.06 }`。卡片宽度是线圈的 **132%**（比圆盘大一圈），
  所以涟漪终态 `scale` 必须 **> 1.32** 才不会被卡片完全挡住 —— 加大卡片要同步加大涟漪终态。
- **FOD 异物检测**（Foreign Object Detection，WPC Qi 的标准安全机制）：由 FOD 为 true 驱动，
  一枚金属币落到线圈偏左下，配**琥珀色**告警涟漪 + 底光呼吸（节奏比 NFC 快），角标「Foreign object · FOD」
  放在 NFC「NFC detected」角标下方（`top:126%`），两层同开时上下错开、硬币压在 NFC 卡之上。
  硬币是 `src/assets/uk-one-pound.png`（生成的 1 英镑图，白底抠成透明，256×256）。
- **状态面板**：底部两个 `.monitor`（Charging / Phone As Key），每行 `.wdcm-status-row` 显示
  `.wdcm-status-value` 徽章（`is-ok` 青 / `is-warn` 琥珀 / `is-fail` 红），未上报显示 `—`。
- **解码刷新**：与 SWM 一样用 `link.subscribeFrames` 逐帧实时解码 + `requestAnimationFrame` 合并 `setState`；
  DBC 晚于连接就绪时按 Trace 缓冲由旧到新补解；断开连接时快照清空、全部回到 `—`。
- **两路 CAN 同时接入**：页面底部 `.wdcm-traces` 并排放两个 `ui/CanTrace.tsx`
  （`page="wdcm"` 标题 `CAN 1 Trace`、`page="wdcm2"` 标题 `CAN 2 Trace`），
  两路各自独立 Connect/Disconnect、各自 `Input DBC`（`wdcm.dbc` / `wdcm2.dbc`，`hmi.dbc.v1.wdcm2`），
  可同时在 Config 里选 CH1/CH2 并同时连接。

---

## 8. 图片资源与热区标定方法

- 图片放 `src/assets/`，`import img from '../assets/xxx.png'` 引入（Vite 会打包）。
- 透明背景的 PNG 直接用；需要抠图/旋转时用 Python(Pillow) **独立脚本处理后再放入**，
  不要把处理逻辑写进前端。
- **热区标定流程**（本项目一贯做法，别靠猜）：
  1. 用带坐标网格的放大图逐块核对实物边界；
  2. 记下左上角与宽高，换算成相对原图的百分比；
  3. 写进组件的常量数组（如 `USB_PORTS`），用 `left/top/width/height: %` 定位；
  4. 改图尺寸后必须重新标定（百分比要基于新图重算）。

---

## 9. 验证要求（不要只读代码就下结论）

1. `npm run build` 必须 exit 0（含 `tsc --noEmit`）。
2. 布局类改动必须**看一眼真实渲染**。可用无头浏览器截图（本机已装 Edge）：

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" `
  --headless=new --disable-gpu --hide-scrollbars `
  --screenshot="c:\tmp\shot.png" --window-size=1280,720 `
  --virtual-time-budget=5000 http://localhost:5173
```

   （注意：无头方式只能截默认 Tab；要看其他页需临时改 `App.tsx` 的初始 `activeTab`，
   截完**务必改回 `'window'`**。）
3. 检查点：页面是否溢出 720、有无裁切/重叠、文字是否被挤压、留白是否失衡。
4. 不要用"代码分析"代替真实截图。之前出现过"源码看着没问题、实际已溢出"的情况。
5. 验"音频下行播放"时，本机没有 4 路 UAC，办法是**临时**往 `index.html` 塞一段脚本：
   覆写 `navigator.mediaDevices.enumerateDevices` 造 4 个假声卡，再自动点 Tab、选一个合成 WAV。
   这段是 `TEMP-VERIFY` 用的，**验完必须删干净**（`git diff -- index.html` 应当为空），
   一次性脚本不要留在仓库里。
6. 页面上的蓝牙状态**没有模拟路径**，不接硬件时想验状态机，用假串口（`navigator.serial` 给一个
   `ReadableStream`/`WritableStream` 假 port），把真实串口日志里的 RX 帧灌进去。做法见会话记录里的
   `entry_ingest.ts` 思路：`serialLink.onFrame -> bta.ingest`，然后读 `bta.getSnapshot()` 断言。
   仓库里**不要留**这类脚本。

---

## 10. 历史踩坑（别再踩）

| 问题 | 原因 / 解法 |
|---|---|
| store 更新后不重渲染 | `subscribe/getSnapshot` 写成了普通方法丢了 `this`；或 `notify` 没造新对象 |
| 切 Tab 后按键串台 | 键盘监听没判断当前 `activeTab` |
| 自动键被当成手动键 | `WindowPage.handlePress` 漏传第 4 个参数 `stage` |
| 自动关窗时手动键闪亮 | 高亮用了 `moving`（含惯性），应改用 `drive` |
| 面板样式不生效 | `.swm-*` 规则在后面覆盖了 `.cwcm-*`，需提高选择器特异性 |
| 页面底部被裁 | 固定高度累加超过 720，`body` 不允许滚动 |
| Pi 上 Chromium 一启动就 SEGV（日志只剩 `close object N: 无效的参数`） | Bookworm/Wayfire 上原生 Wayland 后端崩；加 `--ozone-platform=x11` 走 XWayland，且删掉 `--use-gl=angle --ignore-gpu-blocklist`（2026-11-30 实测） |
| `grim -t jpeg` 报 `jpeg support disabled` | 这个 grim 构建没编 jpeg；先截 png 再 `convert -resize 1024x -quality 65` 转 jpg，并在本地收小图（PAN 传几百 KB 会断） |
| PAN 在大流量（scp/截图原图）时断 | Pi 板载蓝牙与 Wi-Fi 共存 + 桌面 Realtek 叠加；小命令不受影响，传文件一律先压小 |
| 重启后点「连接时使用 → 接入点」报 `Couldn't connect to the device` | Windows 这颗 Realtek 在首次掉线后卡死；Windows 日志里那段时间一条蓝牙事件都没有。把蓝牙开关关 10 秒再开，第二次加入通常就成（2026-11-30 实测） |
| PAN 连上几十秒就掉、之后连不上 | Pi 同时连了 Wi-Fi（`NewBund-Guest-FO`）与蓝牙抢同一颗芯片；用户决定保留 Wi-Fi，所以接受这个频率 |
| PowerShell 里 `python -c` 多行脚本报语法错 | `r"..."` 的前缀被吞；改成写临时 `.py` 文件再执行 |
| 终端 `npm` 找不到 | PATH 未刷新，用 `%USERPROFILE%\.local\lib\nodejs\npm.cmd` |
| 预览空白 | dev server 重启后 IDE 预览未重连；刷新或确认端口 5173 |
| 状态文字被省略号截掉 | `.bta-audio-state` 在头栏最多 560px（以前在卡片头里只有 248px）；文案写短，完整文本放 `title` |
| WCCM-BT 整页变窄、品牌文字居中、按钮折行 | `.swm-stage:not(.cwcm-stage)` 给了 `align-items:center`，`.bta-radio` 必须显式 `align-items:stretch` |
| 头栏一行塞不下 | 曾因此拆成两行（`.bta-head-main` + `.bta-head-route`）。2026-11-27 整行删除第一行后只剩 `.bta-head-route`，一行放得下；**别再把模块名/ANC/Limiter 那组加回来** |
| `setSinkId` 报 `NotSupportedError` 被当成"要授权" | 按规范它是"这路输出不存在/不可用"，和 `NotFoundError` 同类；只有 `SecurityError`/`NotAllowedError` 才是权限问题 |
| 控制台里调 store 显示"未初始化" | Vite dev 改过文件后组件用的是带 `?v=` 的模块，`import('/src/domain/x.ts')` 拿到的是**另一个实例**；先刷新页面再验 |
| 无头截图里 `NotAllowedError` | 脚本合成的 `.click()` 不是真实手势，自动播放被拦是正常现象，别当成 bug |
| 点「连接」没反应 / 状态写"浏览器不支持" | 用 IP 或 `file://` 打开了；Web Serial 只在 `http://localhost` 这类安全上下文里有 |
| 连接报 `NetworkError` | COM 被供应商上位机占着（串口独占），先关上位机 |
| 改了 `CDC` 表里的 pt 就不通 | 0x2001/0x2003 实机是 pt=1、0x3017 是 4，跟规范不一致但模块只认实机值 |
| 分不清页面上哪些是真实发生的 | 这就是模拟被全删的原因。**别再往这页加假设备/假电量/假播放状态**；没报就显示 `—` |
| 蓝牙使能按钮点了不回显 | 曾有的按钮（2026-11-27 已随头栏第一行删除）。所有开关状态只认模块上报（`0x2002`/`0x2006`），不做本地乐观更新 |
| 把 `EnumBTConnectivityState` 当成 0/1/2 | proto 是 **1=ENABLED、2=DISABLED**，不是 INITIALIZATION 那套 |
| 点扫描没反应 | 先看提示行的回执：模块蓝牙关着时 `0x0012` 回 `REJECTED(2)`。连上 ≠ 蓝牙已使能 |
| `0x3018` 解析出 0 台设备 | id 列表是 **packed** 编码（`12 01 01` 一个 LEN 里塞多条 varint），用 `pbRepeated()` 解，别直接取 `m[2]` 的数字 |
| 页面卡住 / 报 `WritableStream is locked` | 多个 `send()` 并发 `getWriter()`。`serialLink` 内部有 `writeChain` 排队，发帧一律走 `send()` |
| RSSI 显示成 18 亿 / 0 | 负数 int32 是 10 字节补码，`pbDecode` 只留低 32 位，取值用 `pbInt32()` |
| `0x3016` 里的设备状态读到 0 | 模块把 `device_state` 放在**字段 5**，供应商上位机的 proto 错位到 6（读出来永远是 NULL）。别照抄他们的字段号 |
| CWCM 点「连接」报 `cwcm-lin 未绑定 XL2 端口` | XL2 已到货（桌面 / Pi 均已识别），先检查 USB 连接与顶栏 `Config` 里 CWCM 是否选到 CH3（`<UID>/2`）；原始报错是英文 `channel is not currently enumerated` |
| 已绑定却仍报「未绑定 XL2 端口」 | `POST /channels` 不解析逻辑网名（`POST /messages` 会）。2026-12-14 曾改为先查 `GET /bench`，2026-12-17 起 CWCM 直接用 Config 的物理选择器（`<UID>/<port>`），不再依赖 `/bench` / `--project` |
| CAN 点 Connect 报 `CAN open configuration is invalid` | `POST /channels` 的 CAN 仲裁波特率参数名是 `nominal_bitrate`（`bitrate` 是 LIN 专用）；正确写法 `{channel, mode:'normal', nominal_bitrate:'500K', termination:'120'}`（2026-12-17 实测） |
| Config 弹窗一直显示 `Detecting XL2…` / 目标列是 `—` | `GET /api/v1/devices` 首次枚举硬件可能要几秒（已加 8 s 超时），等设备条出现 `BM-USB-XL2 · SN … · UID …` 再点 Connect；XL2 掉线/换口时点弹窗里的 Refresh |
| CWCM 页在 `file://` / `npm run preview` 下连不上 | `/api` 是相对路径，`file://` 没有宿主；preview 已在 `vite.config.ts` 里配了代理（2026-11-26 补） |
| master-read 拿不到应答数据 | 返回体在 OpenAPI 里没写 payload 字段。已实测帧数据在 `result.data`（2026-11-26），`extractFrameData()` 只读这一处 |
| 发了 0x3C 没进休眠 | 0x3C 是**诊断帧，classic 校验和**，不是 enhanced；ID 0x3C / 数据全 0 缺一不可 |
| 休眠后再使能起不来 | 要先发 `sync-break` 唤醒，等 150 ms 再起 70 ms 周期（真机未验，可能要加长） |
| 以为"没有 LIN 时 LED 亮 100%" | 那是 2026-04-28 供应商流程图的旧结论，已被 2026-11-26 休眠策略覆盖。**没有 LIN 就没有唤醒**，模块不进工作态，充电停 + LED 灭（2026-11-27 用户确认） |
| 零件号拼出来缺字符 / 乱序 | 0x27 每帧只带 2 个字符 + 块号，必须按 `WCCMPartNoBlkNo` 0–11 归位拼 24 字符 |
| 页面上的 PB/SPB 电压谁给 | 台架（BCMA 角色）自己供，ESIS 里是 BCMA 发布；默认 140 = 14.0 V，别指望模块上报 |
| LDF 里 `MasterReqB0` 报"未定义" | 诊断信号在**单独的 `Diagnostic_signals` 段**（只有 名称,位数,初始值），不在 `Signals` 段；`ldf.ts` 两段都读 |
| LDF 调度表解析出一堆 `FreeFormat` | 自动寻址表里 `FreeFormat { 0x7F, … } delay 20 ms;` 是**帧条目**不是表；只取 `Schedule_tables` 的顶层块（`topLevelBlocks`） |
| LDF 自检报"16 个信号未用" | `Diag*_L15` 那组在 `cwcm.ldf` 里只被 `Signal_representation` 引用、不进任何帧，是文件原样；不是解析漏了 |

---

## 11. 代码风格

- **UI 文案（标签/按钮/状态/提示/Trace 描述）：英文**，给英国领导演示用（2026-11-27 定）；
  代码注释：中文。标识符：英文。数字与英文标签沿用实物/报文原名（如 `EIPowerStatus`）。
- **例外：报错/诊断文本可保留中文**（用户 2026-11-27 明确允许），例如连接失败原因、
  串口/LIN 打开错误；它们大多只在 `title`/Trace 里出现，不占头栏版面。
- 新增 UI 文案时英文通常比中文长 —— 改完必须在 1280×720 下截图确认没折行/裁切（见第 9 节）。
- 组件函数导出用 `export function Xxx()`，不用 `default`（`App.tsx` 除外）。
- 不引入新依赖前先问；本项目刻意保持零 UI 库、单 CSS 文件。
- 一次性脚本（图像处理、校验）不要留在仓库里。

---

## 12. 待办（Next）

- [x] **SWM 默认 DBC**：`public/dbc/swm.dbc` 已放入（SWM_A_MOTION1_NCR26Q1，0x46 64 字节 CAN FD）
- [x] **WDCM 默认 DBC（2026-12-18）**：`public/dbc/wdcm.dbc`（BO / Classic）与 `public/dbc/wdcm2.dbc`（SHAKA / CAN FD）已放入并接解码
- [ ] **默认 DBC（SWS）**：用户后续提供，放 `public/dbc/sws.dbc`。收到前页面显示 `No DBC`
- [x] **Windows 页默认 LDF**：`public/ldf/window.ldf` 已放入（DRDM/DRDSP LIN1 NCR23Q4）；实际编解码在 `windowLink.ts` 固定实现
- [x] **Windows LIN 真机联调（2026-12-17）**：DRDSP 从节点实测 `V8E2-14D340-CB`、两个拨杆请求；
  注意实物是 enhanced checksum（LDF 写 classic），已按 LIN 2.1/enhanced 通信
- [ ] **Windows 背光控制未解决（2026-12-17 挂起，用户先换其他模块）**：ON/OFF 与亮度不生效
  （详见 §7 Windows Testing）。已排除独立唤醒/休眠与 checksum 问题；下一步：全零 `0x26` 对照、`DZM=4`、
  补 `0x30` 周期帧、确认实物是否 NCR26Q4 版新 LDF 位布局
- [x] **SWM 点亮（Stage 2）**：用默认 `swm.dbc` 解码真实 `0x46` → 6 个监控面板/热区（实机验证，见 §7）
- [ ] **SWS 点亮（Stage 2）**：待 DBC 到位后用同样方式解码驱动热区/面板；
      并补 SWM/WDCM 超时全灭（目前断开时由页面直接显示 `—`，未做帧超时保持逻辑）
- [ ] WDCM 后续：CAN 2 / SHAKA 台架收帧（`0x123` / `0x70`）尚未打通（页面 TEST ON 已能发 NM `0x59E`，
      但 CH2 仍无 RX）；Configuration Area 已支持 PowerMode（CAN 1 `0xB4`）、KeyScanImminent（CAN 1 `0x3FB`）、
      SOTAPrepRequest（CAN 2 `0x0A0`）下发，充电功率档位下发、NFC/FOD 真实触发条件仍需实车/台架验证
- [ ] **WCCM-BT 页真机联调**：模拟已全删，页面动作全部走 `serialLink`，但只在假串口上验过状态机。
      真机要逐条确认：扫描 `0x0011`/取消 `0x0013`、配对 `0x0021`、连接 `0x0031`、
      断开 `0x0033`、挂载 `0x0041`、音量/静音 `0x2021`（蓝牙使能 `0x2001`、ANC `0x2031`、Limiter `0x2041`
      的页面入口已于 2026-11-27 随头栏第一行删除，联调时用上位机对照即可）；
      Trace 里能看到成对回执就算通。已确认 `0x3018` 只回 id 列表，名字/属性靠 `0x3015→0x3016`
      那组查询补（页面已自动发），真机上确认这组查询回包齐全
- [ ] **出声功能上台架实测**：本机只有 1 路输出，`audioout.ts` 全程是用假设备列表（4 路 `WCCM UAC Ch-x`）验的；
      真机要确认"四路各选一首 → 四台耳机是否各自出声"，并确认上位机运行时能不能同时占住 UAC（独占模式）
- [ ] 页面复审提过、尚未拍板的两项：Zone 占用标注、一键"全部断开 + 清空配对"
      （ANC/Limiter 那一项随控件删除自然取消）
- [ ] 确认 ANC / Limiter 两族报文（0x2031~0x2046）在真实模块上的实际编号——供应商上位机未实现，目前只有 SSRD 依据；
      页面已不再下发这两族，等需要时再加回控件
- [x] **CWCM LIN 真机联调**：已接真实 XL2 + WCCM（0x27 零件号 `V8E2-219208-AA02` / 序列号
      `6001021320000668` 实测拼满；接插件松动会全静默，重插即可）。通道由 Config 选（默认 CH3），
      `pullup 1k / power off / 19.2k / master / enhanced` 参数沿用；0x3C 休眠 / sync-break 唤醒仍需现场按需复验
- [ ] **CWCM 调度范围**（2026-11-27 定：先只发 0x26/0x27）：真机上模块若报通讯/总线错误，
      再考虑补 Normal_L5 的 0x21–0x25（那五帧在 LDF 里是别的节点发布的）
- [ ] **CWCM LIN Trace 升级**（2026-11-27 评估，**决定等 XL2 后再做**；新帧置顶已于 2026-12-01 完成）：
      现状是 200 行 ≈ 7 s、时戳只到秒、无原始字节列/过滤/导出。升级项：毫秒时戳 + Δt、DLC + 数据 hex 列、
      暂停（置顶后已不需要自动滚动）、按 ID/方向过滤、1000 行、CSV 导出；以及**用已导入的 LDF 解码**
      （LDF 已在页面上载入：0x21–0x27 + 0x3C/0x3D，17 帧 / 97 信号，`domain/ldf.ts` 已解析出
      factor/offset/枚举，差信号解码 + 行内展开 + 信号监视表）；
      进阶可选：用 BMCLI `/messages/stream`（SSE，硬件时戳 + gap 事件）替代现在的软件时戳同步事务
- [x] **XL2 已到（2026-12-17）**：页面通道改由顶栏 Config 选择（默认 Windows→CH4、SWM→CH2、SWS→CH1、CWCM→CH3、WDCM CAN1/2→CH1+CH2），
      物理选择器用 `/devices` 的 UID 动态拼；`.bmcli` 里的逻辑网绑定只保留给命令行工具使用
      （Pi 上还需要时再 `bmcli bench init --network=... --channel=<SN/port>`）
- [ ] 接真实硬件：树莓派 GPIO（若还有其它节点需要）、CAN 收发（LIN 已走 XL2 方案）
