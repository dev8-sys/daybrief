# Dashboard: log each Git Bash command with a timestamp (sourced from ~/.bashrc).
__dash_file="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/data/terminal.jsonl"   # works wherever Daybrief is installed
__dash_esc() { local s=${1//\\/\\\\}; s=${s//\"/\\\"}; printf '%s' "${s//$'\t'/\\t}"; }
__dash_log() {
  local c; c=$(HISTTIMEFORMAT= history 1 | sed -E 's/^ *[0-9]+ *//')
  { [ -z "$c" ] || [ "$c" = "$__dash_last" ]; } && return
  __dash_last="$c"
  shopt -s nocasematch
  if [[ "$c" =~ password|passwd|secret|token|apikey|api_key|bearer\  ]]; then shopt -u nocasematch; return; fi
  shopt -u nocasematch
  printf '{"ts":"%(%Y-%m-%dT%H:%M:%S%z)T","shell":"git-bash","cwd":"%s","cmd":"%s"}\n' -1 \
    "$(__dash_esc "$(cygpath -w "$PWD" 2>/dev/null || echo "$PWD")")" "$(__dash_esc "$c")" \
    >> "$__dash_file"
}
case "$-" in *i*) PROMPT_COMMAND="__dash_log${PROMPT_COMMAND:+;$PROMPT_COMMAND}";; esac
