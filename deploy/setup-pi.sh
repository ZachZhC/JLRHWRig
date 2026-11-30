#!/bin/bash
# 树莓派一次性安装脚本：在树莓派上运行  bash setup-pi.sh
#
# 作用：
#   1. 安装 Chromium、python3（BMCLI 不可用时的静态兜底）
#   2. 配置串口权限
#   3. 关闭屏幕休眠
#   4. 安装 BT-NAP 开机自启
#   5. 立即启动 HMI（kiosk.sh 会拉起 BMCLI Web 并托管 dist）
#
# 前提：已将整个 window-bench-hmi 目录（含 dist/ 和脚本）放到树莓派某处
#       脚本会自动识别自身所在目录，不需要硬编码路径
#
# 重启后：进入桌面，手动运行  ~/window-bench-hmi/kiosk.sh  即可打开 HMI

set -e

# --- 自动定位脚本所在目录 ---
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HMI_DIR="$SCRIPT_DIR"
KIOSK_SH="${HMI_DIR}/kiosk.sh"

if [ ! -f "$KIOSK_SH" ]; then
  echo "[setup] 未找到 kiosk.sh（期望位置：$KIOSK_SH）" >&2
  exit 1
fi

echo "========================================"
echo " HMI 安装脚本"
echo " 项目目录: $HMI_DIR"
echo "========================================"

NEED_RELOGIN=0

# 1. 安装 Chromium 与 python3
echo "[1/5] 检查依赖 ..."
if ! command -v chromium-browser >/dev/null 2>&1 && ! command -v chromium >/dev/null 2>&1; then
  echo "  安装 Chromium ..."
  sudo apt-get update -qq && sudo apt-get install -y -qq chromium-browser 2>/dev/null \
    || sudo apt-get install -y -qq chromium
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "  安装 python3 ..."
  sudo apt-get update -qq && sudo apt-get install -y -qq python3
fi
echo "  依赖 OK"

# 2. 串口权限：WCCM 的 /dev/ttyACM* 只有 dialout 组可读写，
#    不在组里时浏览器点「连接」根本列不出串口（不是代码问题）
echo "[2/5] 检查串口权限 ..."
if id -nG "$USER" | tr ' ' '\n' | grep -qx dialout; then
  echo "  $USER 已在 dialout 组"
else
  echo "  将 $USER 加入 dialout 组 ..."
  sudo usermod -aG dialout "$USER"
  NEED_RELOGIN=1
  echo "  已加入，需重新登录（或重启）后生效"
fi

# 3. 关闭屏幕休眠
echo "[3/5] 关闭屏幕休眠 ..."
if command -v raspi-config >/dev/null 2>&1; then
  sudo raspi-config nonint do_blanking 1 2>/dev/null || true
fi
command -v xset >/dev/null 2>&1 && xset s off -dpms 2>/dev/null || true
echo "  已关闭"

# 4. BT-NAP 开机自启：NetworkManager 的 autoconnect 可能早于 bluetoothd 就绪
echo "[4/5] 配置 BT-NAP 开机自启 ..."
if [ -f "${HMI_DIR}/rig-bt-nap.sh" ] && [ -f "${HMI_DIR}/rig-bt-nap.service" ] \
   && command -v nmcli >/dev/null 2>&1 \
   && nmcli -t -f NAME connection show | grep -qx 'bt-nap'; then
  sudo install -m 0755 "${HMI_DIR}/rig-bt-nap.sh" /usr/local/sbin/rig-bt-nap.sh
  sudo install -m 0644 "${HMI_DIR}/rig-bt-nap.service" /etc/systemd/system/rig-bt-nap.service
  sudo systemctl daemon-reload
  sudo systemctl enable --now rig-bt-nap.service || true
  echo "  已启用 rig-bt-nap.service"
else
  echo "  跳过（缺 rig-bt-nap 文件、无 nmcli，或尚未创建 bt-nap 连接）"
fi

# 5. 赋权 + 开机自启 + 杀掉旧实例 + 立即启动
echo "[5/5] 启动 HMI ..."
chmod +x "$KIOSK_SH"
[ -f "${HMI_DIR}/configure-buttons.sh" ] && chmod +x "${HMI_DIR}/configure-buttons.sh"

# 开机自启：XDG autostart（lightdm 已配 autologin-user，登录桌面即执行）
mkdir -p "$HOME/.config/autostart"
cat > "$HOME/.config/autostart/rig-kiosk.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Rig HMI Kiosk
Comment=Fullscreen HMI on the rig display
Exec=${KIOSK_SH}
Terminal=false
X-GNOME-Autostart-enabled=true
EOF
echo "  已安装开机自启: $HOME/.config/autostart/rig-kiosk.desktop"

pkill -f "kiosk.sh" 2>/dev/null || true
pkill -f "chromium.*127.0.0.1:8080" 2>/dev/null || true
sleep 1
nohup "$KIOSK_SH" >/dev/null 2>&1 &

echo "========================================"
echo " 安装完成，HMI 已启动"
echo " 重启后会自动全屏打开（无需手动运行）"
if [ "$NEED_RELOGIN" = "1" ]; then
  echo ""
  echo " ⚠ 串口权限刚配置：注销重新登录（或 sudo reboot）后，"
  echo "   WCCM-BT 页才列得出串口"
fi
echo "========================================"
