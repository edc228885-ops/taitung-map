$ErrorActionPreference = "Stop"

$Port = 8789
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Listener = [System.Net.HttpListener]::new()
$Listener.Prefixes.Add("http://127.0.0.1:$Port/")

function Send-Text($Response, [int]$Status, [string]$Text, [string]$ContentType) {
    $Bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
    $Response.StatusCode = $Status
    $Response.ContentType = $ContentType
    $Response.Headers["Cache-Control"] = "no-store"
    $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Response.Close()
}

function Send-Json($Response, [int]$Status, $Object) {
    $Json = $Object | ConvertTo-Json -Depth 20 -Compress
    Send-Text $Response $Status $Json "application/json; charset=utf-8"
}

function Normalize-Town([string]$Town) {
    if ([string]::IsNullOrWhiteSpace($Town)) { return "" }
    $Value = $Town.Trim()
    if ($Value.StartsWith("V", [System.StringComparison]::OrdinalIgnoreCase)) {
        return $Value.Substring(1).PadLeft(2, "0")
    }
    return $Value.PadLeft(2, "0")
}

function Split-LandNo([string]$Raw) {
    $Normalized = ($Raw.Trim() -replace "[\s/_]+", "-")
    $Normalized = $Normalized.Replace([char]0xFF0D, "-").Replace([char]0x2014, "-").Replace([char]0x2013, "-")
    $Parts = $Normalized.Split("-")
    $Main = [int](($Parts[0] -replace "\D", ""))
    $Sub = 0
    if ($Parts.Length -gt 1 -and (($Parts[1] -replace "\D", "") -ne "")) {
        $Sub = [int](($Parts[1] -replace "\D", ""))
    }
    if ($Main -le 0) { throw "Invalid land number format. Use 872-4 or 340." }
    return @{ Main = $Main; Sub = $Sub }
}

function Invoke-TtgisPost([string]$Url, [hashtable]$Body) {
    $Pairs = @()
    foreach ($Key in $Body.Keys) {
        $Pairs += [System.Uri]::EscapeDataString($Key) + "=" + [System.Uri]::EscapeDataString([string]$Body[$Key])
    }
    $Payload = [string]::Join("&", $Pairs)
    $Bytes = [System.Text.Encoding]::UTF8.GetBytes($Payload)
    $Request = [System.Net.HttpWebRequest]::Create($Url)
    $Request.Method = "POST"
    $Request.ContentType = "application/x-www-form-urlencoded; charset=UTF-8"
    $Request.ContentLength = $Bytes.Length
    $Request.UserAgent = "Mozilla/5.0 Codex local parcel navigator"
    $Request.Referer = "https://ttgis.taitung.gov.tw/m_public/"
    $Request.Timeout = 20000
    $Stream = $Request.GetRequestStream()
    $Stream.Write($Bytes, 0, $Bytes.Length)
    $Stream.Close()
    $Response = $Request.GetResponse()
    $Reader = [System.IO.StreamReader]::new($Response.GetResponseStream(), [System.Text.Encoding]::UTF8)
    try {
        return $Reader.ReadToEnd()
    } finally {
        $Reader.Close()
        $Response.Close()
    }
}

function Convert-ColdFusionJson([string]$Text) {
    $Trimmed = $Text.Trim()
    try {
        return $Trimmed | ConvertFrom-Json
    } catch {
        $ArrayStart = $Trimmed.IndexOf("[")
        $ObjectStart = $Trimmed.IndexOf("{")
        $Starts = @($ArrayStart, $ObjectStart) | Where-Object { $_ -ge 0 } | Sort-Object
        if ($Starts.Count -eq 0) { throw "TTGIS response is not JSON." }
        $Start = $Starts[0]
        $End = [Math]::Max($Trimmed.LastIndexOf("]"), $Trimmed.LastIndexOf("}"))
        if ($End -le $Start) { throw "TTGIS response is not JSON." }
        return $Trimmed.Substring($Start, $End - $Start + 1) | ConvertFrom-Json
    }
}

function Convert-Twd97ToWgs84([double]$X, [double]$Y) {
    $A = 6378137.0
    $B = 6356752.314245
    $Lng0 = 121.0 * [Math]::PI / 180.0
    $K0 = 0.9999
    $Dx = 250000.0
    $E = [Math]::Sqrt(1 - [Math]::Pow($B / $A, 2))
    $E2 = [Math]::Pow($E, 2) / (1 - [Math]::Pow($E, 2))
    $XAdj = $X - $Dx
    $M = $Y / $K0
    $Mu = $M / ($A * (1 - [Math]::Pow($E, 2) / 4 - 3 * [Math]::Pow($E, 4) / 64 - 5 * [Math]::Pow($E, 6) / 256))
    $E1 = (1 - [Math]::Sqrt(1 - [Math]::Pow($E, 2))) / (1 + [Math]::Sqrt(1 - [Math]::Pow($E, 2)))
    $Fp = $Mu `
        + (3 * $E1 / 2 - 27 * [Math]::Pow($E1, 3) / 32) * [Math]::Sin(2 * $Mu) `
        + (21 * [Math]::Pow($E1, 2) / 16 - 55 * [Math]::Pow($E1, 4) / 32) * [Math]::Sin(4 * $Mu) `
        + (151 * [Math]::Pow($E1, 3) / 96) * [Math]::Sin(6 * $Mu) `
        + (1097 * [Math]::Pow($E1, 4) / 512) * [Math]::Sin(8 * $Mu)
    $C1 = $E2 * [Math]::Pow([Math]::Cos($Fp), 2)
    $T1 = [Math]::Pow([Math]::Tan($Fp), 2)
    $R1 = $A * (1 - [Math]::Pow($E, 2)) / [Math]::Pow(1 - [Math]::Pow($E, 2) * [Math]::Pow([Math]::Sin($Fp), 2), 1.5)
    $N1 = $A / [Math]::Sqrt(1 - [Math]::Pow($E, 2) * [Math]::Pow([Math]::Sin($Fp), 2))
    $D = $XAdj / ($N1 * $K0)
    $Lat = $Fp - ($N1 * [Math]::Tan($Fp) / $R1) * (
        [Math]::Pow($D, 2) / 2 `
        - (5 + 3 * $T1 + 10 * $C1 - 4 * [Math]::Pow($C1, 2) - 9 * $E2) * [Math]::Pow($D, 4) / 24 `
        + (61 + 90 * $T1 + 298 * $C1 + 45 * [Math]::Pow($T1, 2) - 252 * $E2 - 3 * [Math]::Pow($C1, 2)) * [Math]::Pow($D, 6) / 720
    )
    $Lng = $Lng0 + (
        $D `
        - (1 + 2 * $T1 + $C1) * [Math]::Pow($D, 3) / 6 `
        + (5 - 2 * $C1 + 28 * $T1 - 3 * [Math]::Pow($C1, 2) + 8 * $E2 + 24 * [Math]::Pow($T1, 2)) * [Math]::Pow($D, 5) / 120
    ) / [Math]::Cos($Fp)
    return @{
        lat = $Lat * 180.0 / [Math]::PI
        lng = $Lng * 180.0 / [Math]::PI
    }
}

function Get-PointFromWkt([string]$Wkt) {
    $Match = [regex]::Match($Wkt, "POINT\s*\(\s*([0-9.]+)\s+([0-9.]+)\s*\)", "IgnoreCase")
    if (-not $Match.Success) { return $null }
    return @{
        x = [double]$Match.Groups[1].Value
        y = [double]$Match.Groups[2].Value
    }
}

$Listener.Start()
Write-Host "Taitung parcel navigator local service: http://127.0.0.1:$Port/"

while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $Request = $Context.Request
    $Response = $Context.Response
    try {
        $Path = $Request.Url.AbsolutePath
        if ($Path -eq "/api/sections") {
            $Town = Normalize-Town $Request.QueryString["town"]
            if ($Town -eq "") { Send-Json $Response 400 @{ ok = $false; error = "Missing town code." }; continue }
            $Text = Invoke-TtgisPost "https://ttgis.taitung.gov.tw/m_public/CFM2/getParcelSection.cfm" @{ TOWN = $Town }
            $Rows = Convert-ColdFusionJson $Text
            $Sections = @($Rows | ForEach-Object { @{ code = $_.VALUE; name = $_.KEY } })
            Send-Json $Response 200 @{ ok = $true; sections = $Sections }
            continue
        }

        if ($Path -eq "/api/parcel") {
            $Town = Normalize-Town $Request.QueryString["town"]
            $Sect = [string]$Request.QueryString["sect"]
            $RawLandNo = [string]$Request.QueryString["landNo"]
            if ($Town -eq "" -or $Sect -eq "" -or $RawLandNo -eq "") {
                Send-Json $Response 400 @{ ok = $false; error = "Missing town, section, or land number." }
                continue
            }
            $Land = Split-LandNo $RawLandNo
            $Text = Invoke-TtgisPost "https://ttgis.taitung.gov.tw/m_public/CFM2/getParcelLocal.cfm" @{
                town_code = $Town
                sect_code = $Sect
                parcel_no1 = [string]$Land.Main
                parcel_no2 = $(if ($Land.Sub -eq 0) { "" } else { [string]$Land.Sub })
            }
            $Rows = @(Convert-ColdFusionJson $Text)
            if ($Rows.Count -eq 0) {
                Send-Json $Response 404 @{ ok = $false; error = "TTGIS has no matching parcel." }
                continue
            }
            $Row = $Rows[0]
            $Point = Get-PointFromWkt $Row.XY_WKT
            if ($null -eq $Point) {
                Send-Json $Response 502 @{ ok = $false; error = "TTGIS response has no center point." }
                continue
            }
            $Center = Convert-Twd97ToWgs84 $Point.x $Point.y
            $Label = "$($Row.TOWN)$($Row.SECT_NAME)$($Row.LAND_CODE)"
            Send-Json $Response 200 @{
                ok = $true
                parcel = @{
                    label = $Label
                    lat = $Center.lat
                    lng = $Center.lng
                    townCode = $Row.TOWNCODE
                    sectionCode = $Row.SCNO
                    landNo8 = $Row.LANDNO8
                    landCode = $Row.LAND_CODE
                    sectionName = $Row.SECT_NAME
                    source = "ttgis"
                    ttgisUrl = "https://ttgis.taitung.gov.tw/m_public/place/$([System.Uri]::EscapeDataString($Label))"
                }
                raw = $Row
            }
            continue
        }

        $FilePath = if ($Path -eq "/") { Join-Path $Root "taitung_multi_parcel_navigation_fixed.html" } else { Join-Path $Root ($Path.TrimStart("/")) }
        $Resolved = [System.IO.Path]::GetFullPath($FilePath)
        if (-not $Resolved.StartsWith($Root)) { Send-Text $Response 403 "Forbidden" "text/plain; charset=utf-8"; continue }
        if (-not (Test-Path -LiteralPath $Resolved)) { Send-Text $Response 404 "Not found" "text/plain; charset=utf-8"; continue }
        $Ext = [System.IO.Path]::GetExtension($Resolved).ToLowerInvariant()
        $Type = if ($Ext -eq ".html") { "text/html; charset=utf-8" } elseif ($Ext -eq ".js") { "application/javascript; charset=utf-8" } elseif ($Ext -eq ".css") { "text/css; charset=utf-8" } else { "application/octet-stream" }
        $Bytes = [System.IO.File]::ReadAllBytes($Resolved)
        $Response.StatusCode = 200
        $Response.ContentType = $Type
        $Response.Headers["Cache-Control"] = "no-store"
        $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
        $Response.Close()
    } catch {
        Send-Json $Response 500 @{ ok = $false; error = $_.Exception.Message }
    }
}
