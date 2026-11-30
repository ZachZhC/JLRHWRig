#!/bin/bash
# 开机把 bt-nap 拉起来：NetworkManager 的 autoconnect 可能早于 bluetoothd 就绪。
set -u

for _ in $(seq 1 60); do
  if nmcli -t -f NAME connection show --active | grep -qx 'bt-nap'; then
    break
  fi
  nmcli connection up bt-nap >/dev/null 2>&1 && break
  sleep 2
done

# 已配对的 Windows 客户端可以直接重连；discoverable 只是方便重新配对。
bluetoothctl power on >/dev/null 2>&1 || true
bluetoothctl discoverable-timeout 0 >/dev/null 2>&1 || true
bluetoothctl pairable-timeout 0 >/dev/null 2>&1 || true
bluetoothctl discoverable on >/dev/null 2>&1 || true
bluetoothctl pairable on >/dev/null 2>&1 || true

if nmcli -t -f NAME connection show --active | grep -qx 'bt-nap'; then
  echo "bt-nap active"
  exit 0
fi
echo "bt-nap failed to activate" >&2
exit 1
