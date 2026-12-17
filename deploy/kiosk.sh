#!/bin/bash
# HMI 看门狗：优先用 BMCLI Web 同源托管 dist（HMI + /api），再全屏打开 Chromium；
# 浏览器崩溃或被杀后 2 秒自动重启。
# 用法：直接运行 ./kiosk.sh
# 依赖：bmcli（推荐）、python3（兜底静态服务）、chromium

set -e

# --- 自动定位 dist：兼容“仓库根目录构建”和“打包后 dist 与脚本同级” ---
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -d "${SCRIPT_DIR}/dist" ]; then
  DIST_DIR="${SCRIPT_DIR}/dist"
elif [ -d "${SCRIPT_DIR}/../dist" ]; then
  DIST_DIR="$(cd "${SCRIPT_DIR}/../dist" && pwd)"
else
  echo "[kiosk] 未找到 dist 目录（检查过 ${SCRIPT_DIR}/dist 和 ${SCRIPT_DIR}/../dist）" >&2
  exit 1
fi

PORT=8080
FALLBACK_PORT=8081
BMCLI_BIN="${HOME}/.local/bin/bmcli"
APP_URL="http://127.0.0.1:${PORT}/"
USE_BMCLI=0

# --- 首选：BMCLI Web 同时托管 HMI 静态文件和 /api，避免 8080 端口冲突 ---
if [ -x "$BMCLI_BIN" ]; then
  HMI_OK=0
  if curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/api/v1/health" >/dev/null 2>&1 \
     && curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/" 2>/dev/null | grep -q 'id="root"'; then
    HMI_OK=1
  fi

  if [ "$HMI_OK" -ne 1 ]; then
    echo "[kiosk] 启动 BMCLI Web，托管 ${DIST_DIR}"
    "$BMCLI_BIN" web stop >/dev/null 2>&1 || true
    sleep 1
    nohup "$BMCLI_BIN" web start \
      --listen="127.0.0.1:${PORT}" \
      --web-root="$DIST_DIR" \
      >>"${HOME}/bmcli-web.log" 2>&1 &
    for _ in $(seq 1 40); do
      if curl -fsS --max-time 1 "http://127.0.0.1:${PORT}/api/v1/health" >/dev/null 2>&1 \
         && curl -fsS --max-time 1 "http://127.0.0.1:${PORT}/" 2>/dev/null | grep -q 'id="root"'; then
        HMI_OK=1
        break
      fi
      sleep 0.5
    done
  fi

  if [ "$HMI_OK" -eq 1 ]; then
    USE_BMCLI=1
  else
    echo "[kiosk] BMCLI Web 启动失败，改用 python 静态服务（CWCM/CAN 页面不可用）" >&2
  fi
else
  echo "[kiosk] 未找到 ${BMCLI_BIN}，改用 python 静态服务（CWCM/CAN 页面不可用）" >&2
fi

if [ "$USE_BMCLI" -ne 1 ]; then
  APP_URL="http://127.0.0.1:${FALLBACK_PORT}/"
fi

# --- 挑选可用的 Chromium（新版 OS 叫 chromium，旧版叫 chromium-browser）---
BROWSER="$(command -v chromium-browser || command -v chromium || true)"
if [ -z "$BROWSER" ]; then
  echo "[kiosk] 未找到 Chromium，请先运行 setup-pi.sh 安装" >&2
  exit 1
fi

echo "[kiosk] 浏览器: $BROWSER"
echo "[kiosk] 页面目录: $DIST_DIR"
echo "[kiosk] 访问地址: $APP_URL"

# --- X11 会话下关闭屏幕休眠 ---
command -v xset >/dev/null 2>&1 && xset s off -dpms 2>/dev/null || true

# --- 单实例看门狗：避免重复启动 kiosk.sh 叠出多个 Chromium 窗口 ---
# 多窗口时按 F11 只退掉最上层窗口，后面还叠着一个全屏窗口，看起来像"退出后过一会又自动全屏"。
LOCK_FILE="/tmp/rig-kiosk.lock"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "[kiosk] 已有 kiosk.sh 在运行，退出" >&2
  exit 0
fi

# 清掉上次残留的同一 profile 的 Chromium，保证只有一个全屏窗口
pkill -f "chromium-browser.*--user-data-dir=${HOME}/.cache/rig-kiosk" 2>/dev/null || true
sleep 1

# --- 主循环：HTTP 服务 + 浏览器全屏，退出 2s 后重启 ---
while true; do
  if [ "$USE_BMCLI" -ne 1 ]; then
    if ! pgrep -f "http.server ${FALLBACK_PORT}" >/dev/null 2>&1; then
      nohup python3 -m http.server "$FALLBACK_PORT" --directory "$DIST_DIR" >/dev/null 2>&1 &
      sleep 1
    fi
  fi

  # 树莓派 Bookworm（Wayfire）上用 Chromium 自带 Wayland 后端会 SEGV（2026-11-30 实测），
  # 强制走 XWayland；旧的 --use-gl=angle/--ignore-gpu-blocklist 在 Bookworm 上会直接崩，不要再加回来。
  # 用 --app + --start-fullscreen 而不是 --kiosk：开机同样全屏且无地址栏，
  # 但 F11 可以退出/恢复全屏（--kiosk 会屏蔽 F11）。
  # 9>&- 关闭看门狗锁的 fd，避免 Chromium 继承锁导致 kiosk.sh 重启时误判已有实例。
  # 树莓派 /etc/chromium.d/00-rpi-vars 会给所有 Chromium 强制加 --force-renderer-accessibility，
  # 实时 Trace（200 行高频刷新）下无障碍树更新很耗 CPU；且系统参数在用户参数之前，仅靠命令行
  # 追加 --disable-renderer-accessibility 不一定能覆盖它，这里用 CHROMIUM_USER_FLAGS 覆盖掉整组
  # 系统默认参数（只保留关闭无障碍，其余参数由下面命令行给全）。
  CHROMIUM_USER_FLAGS="--disable-renderer-accessibility" \
  "$BROWSER" \
    --app="$APP_URL" --start-fullscreen \
    9>&- \
    --noerrdialogs --disable-infobars \
    --disable-session-crashed-bubble --hide-crash-restore-bubble \
    --no-first-run --no-default-browser-check --password-store=basic \
    --disable-pinch --overscroll-history-navigation=0 \
    --ozone-platform=x11 \
    --user-data-dir="${HOME}/.cache/rig-kiosk"
  sleep 2
done
