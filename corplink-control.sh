#!/usr/bin/env bash
set -u
set -o pipefail

uid=${SUDO_UID:-$(id -u)}
real_user=${SUDO_USER:-$(id -un "$uid")}
real_user_home=$(dscl . -read "/Users/$real_user" NFSHomeDirectory 2>/dev/null | awk '{print $2}')
real_user_home=${real_user_home:-/Users/$real_user}
root_services=(
  com.volcengine.corplink.service
  com.volcengine.corplink.systemextension
  com.corplink.mdm.policy
)
root_plists=(
  /Library/LaunchDaemons/com.volcengine.corplink.service.plist
  /Library/LaunchDaemons/com.volcengine.corplink.systemextension.plist
  /Library/LaunchDaemons/com.corplink.mdm.policy.plist
)
gui_services=(
  com.volcengine.corplink.agent
  CorpLink
)
gui_plists=(
  /Library/LaunchAgents/com.volcengine.corplink.agent.plist
  "$real_user_home/Library/LaunchAgents/CorpLink.plist"
)

usage() {
  cat <<'EOF'
Usage:
  sudo corplink-control.sh disable
  sudo corplink-control.sh enable
  corplink-control.sh status
  sudo corplink-control.sh dry-run
EOF
}

require_root() {
  if [[ ${EUID:-$(id -u)} -ne 0 ]]; then
    echo "This command must be run with sudo." >&2
    exit 1
  fi
}

disable_service() {
  local domain=$1
  local label=$2
  echo "Disabling ${domain}/${label}"
  launchctl disable "${domain}/${label}" >/dev/null 2>&1 || true
  launchctl bootout "${domain}/${label}" >/dev/null 2>&1 || true
}

enable_service() {
  local domain=$1
  local label=$2
  local plist=$3
  echo "Enabling ${domain}/${label}"
  launchctl enable "${domain}/${label}" >/dev/null 2>&1 || true
  launchctl bootstrap "${domain}" "${plist}" >/dev/null 2>&1 || true
}

show_status() {
  echo "== launchd system state =="
  launchctl print-disabled system 2>/dev/null | grep -iE 'corplink|volcengine' || true
  echo
  echo "== launchd gui/$uid state =="
  launchctl print-disabled "gui/$uid" 2>/dev/null | grep -iE 'corplink|volcengine|^.*CorpLink' || true
  echo
  echo "== running processes =="
  pgrep -afil 'CorpLink|corplink' || true
}

case "${1:-}" in
  disable)
    require_root
    for label in "${root_services[@]}"; do
      disable_service system "$label"
    done
    for label in "${gui_services[@]}"; do
      disable_service "gui/$uid" "$label"
    done
    sleep 1
    for name in CorpLink CorpLinkExtension corplink-service CorplinkNe; do
      killall "$name" >/dev/null 2>&1 || true
    done
    ;;
  enable)
    require_root
    for i in "${!root_services[@]}"; do
      enable_service system "${root_services[$i]}" "${root_plists[$i]}"
    done
    for i in "${!gui_services[@]}"; do
      enable_service "gui/$uid" "${gui_services[$i]}" "${gui_plists[$i]}"
    done
    ;;
  status)
    show_status
    ;;
  dry-run)
    require_root
    echo "Would disable system services: ${root_services[*]}"
    echo "Would disable gui/$uid services: ${gui_services[*]}"
    echo "Would stop processes: CorpLink CorpLinkExtension corplink-service CorplinkNe"
    ;;
  *)
    usage
    exit 2
    ;;
esac
