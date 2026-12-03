param(
  [Parameter(Mandatory=$true)][string]$WsUrl,
  [Parameter(Mandatory=$true)][string]$OutFile
)
$ErrorActionPreference = 'Stop'
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$WsUrl, $ct).Wait(10000) | Out-Null

function Receive-Message {
  $stream = New-Object System.IO.MemoryStream
  $buffer = New-Object byte[] 65536
  do {
    $segment = New-Object System.ArraySegment[byte] -ArgumentList @(,$buffer)
    $result = $ws.ReceiveAsync($segment, $ct).Result
    $stream.Write($buffer, 0, $result.Count)
  } while (-not $result.EndOfMessage)
  return [System.Text.Encoding]::UTF8.GetString($stream.ToArray())
}

function Send-Cdp([string]$json) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $segment = New-Object System.ArraySegment[byte] -ArgumentList @(,$bytes)
  $ws.SendAsync($segment, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait(20000) | Out-Null
  return Receive-Message
}

Send-Cdp '{"id":1,"method":"Page.enable"}' | Out-Null
$response = Send-Cdp '{"id":2,"method":"Page.captureScreenshot","params":{"format":"png"}}'
$parsed = $response | ConvertFrom-Json
$data = [Convert]::FromBase64String($parsed.result.data)
[System.IO.File]::WriteAllBytes($OutFile, $data)
Write-Output ("saved " + $OutFile + " " + $data.Length + " bytes")
$ws.Dispose()
