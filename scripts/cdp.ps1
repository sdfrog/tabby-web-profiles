param(
    [string]$Expression,
    [int]$Port = 9222,
    [int]$TimeoutSec = 30,
    [string]$TargetUrl = 'app.asar/dist/index.html',
    [string]$ExpressionFile,
    [switch]$BringToFront
)

if ($ExpressionFile) {
    $Expression = [System.IO.File]::ReadAllText($ExpressionFile, [System.Text.Encoding]::UTF8)
}
if (-not $Expression) {
    throw 'Provide -Expression or -ExpressionFile'
}

$ErrorActionPreference = 'Stop'

function Get-Targets {
    $wc = New-Object System.Net.WebClient
    $wc.Encoding = [System.Text.Encoding]::UTF8
    $wc.DownloadString("http://127.0.0.1:$Port/json/list") | ConvertFrom-Json
}

$targets = $null
$deadline = (Get-Date).AddSeconds($TimeoutSec)
while (-not $targets) {
    try {
        $targets = Get-Targets
    } catch {
        if ((Get-Date) -gt $deadline) { throw "DevTools endpoint not available on port $Port" }
        Start-Sleep -Milliseconds 500
    }
}

$page = $targets | Where-Object { $_.type -eq 'page' -and $_.url -like "*$TargetUrl*" } | Select-Object -First 1
if (-not $page) { throw "No page target matching '$TargetUrl' found" }

$ws = [System.Net.WebSockets.ClientWebSocket]::new()
$uri = [Uri]$page.webSocketDebuggerUrl
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync($uri, $ct).GetAwaiter().GetResult()

function Send-Cdp {
    param([string]$Json)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
    $seg = [ArraySegment[byte]]::new($bytes)
    $ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult()
}

function Receive-Cdp {
    $buffer = New-Object byte[] 65536
    $sb = [System.Text.StringBuilder]::new()
    do {
        $seg = [ArraySegment[byte]]::new($buffer)
        $res = $ws.ReceiveAsync($seg, $ct).GetAwaiter().GetResult()
        [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buffer, 0, $res.Count))
    } while (-not $res.EndOfMessage)
    return $sb.ToString()
}

if ($BringToFront) {
    $front = @{ id = 0; method = 'Page.bringToFront'; params = @{} } | ConvertTo-Json -Depth 5 -Compress
    Send-Cdp $front
    Start-Sleep -Milliseconds 400
}

$payload = @{
    id = 1
    method = 'Runtime.evaluate'
    params = @{
        expression = $Expression
        returnByValue = $true
        awaitPromise = $true
        userGesture = $true
    }
} | ConvertTo-Json -Depth 10 -Compress

Send-Cdp $payload

$result = $null
$deadline = (Get-Date).AddSeconds($TimeoutSec)
while ((Get-Date) -lt $deadline) {
    $msg = Receive-Cdp
    $obj = $msg | ConvertFrom-Json
    if ($obj.id -eq 1) {
        $result = $obj
        break
    }
}

$ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, 'done', $ct).GetAwaiter().GetResult()

if (-not $result) { throw 'No response from Runtime.evaluate' }
if ($result.result.exceptionDetails) {
    Write-Output 'EXCEPTION:'
    $result.result.exceptionDetails | ConvertTo-Json -Depth 10
} else {
    $value = $result.result.result.value
    if ($null -eq $value) {
        Write-Output 'undefined'
    } elseif ($value -is [string]) {
        Write-Output $value
    } else {
        $value | ConvertTo-Json -Depth 10
    }
}
