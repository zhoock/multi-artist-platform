#!/usr/bin/env bash
# Non-LIVE QStash shadow flags for multi-artist-platform (run locally after QStash keys exist in Upstash).
# Does NOT set SUBSCRIPTION_QSTASH_TICK_LIVE.
set -euo pipefail
SITE_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$SITE_ROOT"
command -v netlify >/dev/null || { echo "Install netlify CLI"; exit 1; }

set_var() {
  local key="$1"
  local value="$2"
  netlify env:set "$key" "$value" --context production
  echo "set $key (production context)"
}

# Fix callback base if All scope still has localhost
set_var "PUBLIC_APP_URL" "https://smolyanoechuchelko.ru"

set_var "SUBSCRIPTION_QSTASH_ENABLED" "true"
set_var "SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED" "true"
set_var "SUBSCRIPTION_RENEWAL_RECOVERY_ENABLED" "true"

echo ""
echo "Set QStash credentials manually (production context):"
echo "  netlify env:set QSTASH_TOKEN '<from-upstash>' --context production"
echo "  netlify env:set QSTASH_CURRENT_SIGNING_KEY '<from-upstash>' --context production"
echo "  netlify env:set QSTASH_NEXT_SIGNING_KEY '<from-upstash>' --context production"
echo ""
echo "Then: git push / trigger deploy. Verify with:"
echo "  npx tsx scripts/verify-qstash-schedule-migrations.ts"
echo "  (shadow checkout → renewal_schedule_message_id populated; tick logs outcome=shadow)"