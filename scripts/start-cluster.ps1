# Launch 2 local Krikbuzz Live instances sharing a Redis Pub/Sub broker (G1)
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/start-cluster.ps1 -RedisUrl "redis://127.0.0.1:6379"
param(
  [string]$RedisUrl = "redis://127.0.0.1:6379",
  [int]$Port1 = 4000,
  [int]$Port2 = 4001
)

Write-Host "Starting 2-instance Krikbuzz Live cluster with Redis Pub/Sub ($RedisUrl)..." -ForegroundColor Cyan

$env1 = "set PORT=$Port1&& set INSTANCE_ID=node-1&& set REDIS_URL=$RedisUrl&& set DISABLE_SIMULATOR=false&& node server/src/index.js"
$env2 = "set PORT=$Port2&& set INSTANCE_ID=node-2&& set REDIS_URL=$RedisUrl&& set DISABLE_SIMULATOR=true&& node server/src/index.js"

npx concurrently -n node-1,node-2 -c cyan,green $env1 $env2
