#requires -Version 7.2
<#
.SYNOPSIS
Build the local Codex + Claude marketplace ZIP from this working directory.
.EXAMPLE
pwsh -NoProfile -File ./scripts/package-local.ps1 -OutputDirectory ./dist
.DESCRIPTION
Keep local-package-files.txt in sync with runtime files. Build from the
unpacked source tree without Git, a prior official plugin or a network.
Use a fresh output directory for each candidate.
#>
param([string]$OutputDirectory = (Join-Path $PSScriptRoot '../dist'))
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path $PSScriptRoot
$utf8 = [Text.UTF8Encoding]::new($false)
$payload = [Collections.Generic.SortedDictionary[string,byte[]]]::new([StringComparer]::Ordinal)

function Get-Digest([byte[]]$Bytes) {
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Bytes)).ToLowerInvariant()
}

function Read-Manifest([string]$Name) {
    $utf8.GetString($payload[$Name]) | ConvertFrom-Json
}

$paths = Get-Content -LiteralPath "$PSScriptRoot/local-package-files.txt"
foreach ($name in $paths) {
    if ($name -match '(^|/)(profiles|a\.r\.i\.a\._skills|\.aria-private)(/|$)' -or
        ($name -like 'skills/orchestrating-agents/*.json' -and $name -cne 'skills/orchestrating-agents/contracts.schema.json')) {
        throw "Private team data cannot be packaged: $name"
    }
    if ($name -cnotmatch '^[A-Za-z0-9._/-]+$' -or $name -match '(^|/)\.{0,2}(/|$)') {
        throw "Unsafe package path: $name"
    }
    $path = $root
    $sourceName = if ($name -ceq 'README.md') { 'packaging/plugin-readme.md' } else { $name }
    foreach ($part in $sourceName.Split('/')) {
        $path = Join-Path $path $part
        if ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint) {
            throw "Linked package input: $path"
        }
    }
    $payload.Add($name, [IO.File]::ReadAllBytes($path))
}
if (@($paths -cmatch '^skills/[^/]+/SKILL\.md$').Count -ne 16) { throw 'Expected 16 skills' }

$codex = Read-Manifest '.codex-plugin/plugin.json'
$claude = Read-Manifest '.claude-plugin/plugin.json'
$cm = Read-Manifest '.agents/plugins/marketplace.json'
$am = Read-Manifest '.claude-plugin/marketplace.json'
$package = Get-Content -Raw -LiteralPath "$root/package.json" | ConvertFrom-Json
$version = $package.version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $codex.version -cne $version -or
    $claude.version -cne $version -or $am.plugins[0].version -cne $version) {
    throw 'Plugin versions differ or are invalid'
}
foreach ($plugin in $package, $codex, $claude, $cm.plugins[0], $am.plugins[0]) {
    if ($plugin.name -cne 'aria') { throw 'Plugin name must match aria' }
}
if ($cm.name -cne 'aria-dev' -or $am.name -cne $cm.name -or
    $cm.plugins[0].source.source -cne 'local' -or $cm.plugins[0].source.path -cne './' -or
    $am.plugins[0].source -cne './' -or $codex.skills -cne './skills/' -or
    $codex.hooks -cne './skills/using-aria/scripts/codex-hooks.json') {
    throw 'Expected root-local marketplaces and no Codex fallback to Claude hooks'
}
$handlers = (Read-Manifest $codex.hooks.Substring(2)).hooks
foreach ($event in 'SessionStart','UserPromptSubmit','PreToolUse') {
    if ($handlers.$event.Count -ne 1 -or $handlers.$event[0].hooks.Count -ne 1 -or
        $handlers.$event[0].hooks[0].command -cnotlike '*skills/using-aria/scripts/codex-memory.mjs*' -or
        -not $payload.ContainsKey('skills/using-aria/scripts/codex-memory.mjs')) {
        throw "Missing Codex memory handler for $event"
    }
}
# The graph renderer uses ES modules. Exclude source-only Pi/OpenCode entry points.
$metadata = $package | Select-Object name, version, type | ConvertTo-Json -Compress
$payload.Add('package.json', $utf8.GetBytes("$metadata`n"))

$checksums = foreach ($pair in $payload.GetEnumerator()) {
    "$(Get-Digest $pair.Value)  $($pair.Key)`n"
}
$payload.Add('SHA256SUMS', $utf8.GetBytes($checksums -join ''))

# Fixed timestamps, ordinal order and stored bytes avoid compressor variance.
$buffer = [IO.MemoryStream]::new()
try {
    $archive = [IO.Compression.ZipArchive]::new($buffer, 'Create', $true)
    try {
        foreach ($pair in $payload.GetEnumerator()) {
            $entry = $archive.CreateEntry($pair.Key, [IO.Compression.CompressionLevel]::NoCompression)
            $entry.LastWriteTime = [DateTimeOffset]::new(2000,1,1,0,0,0,[TimeSpan]::Zero)
            $executable = $pair.Key -eq 'hooks/run-hook.cmd' -or
                ($pair.Value.Length -ge 2 -and $pair.Value[0] -eq 35 -and $pair.Value[1] -eq 33)
            $entry.ExternalAttributes = if ($executable) { 0x81ed0000 } else { 0x81a40000 }
            $stream = $entry.Open()
            try { $stream.Write($pair.Value, 0, $pair.Value.Length) } finally { $stream.Dispose() }
        }
    } finally { $archive.Dispose() }
    $bytes = $buffer.ToArray()
} finally { $buffer.Dispose() }

$fileName = "aria-$version.zip"
$directory = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
$zip = Join-Path $directory $fileName
[void][IO.Directory]::CreateDirectory($directory)
if (Test-Path -LiteralPath "$zip.sha256") { throw "Checksum already exists: $zip.sha256" }
$output = [IO.File]::Open($zip, 'CreateNew', 'Write')
try { $output.Write($bytes, 0, $bytes.Length) } finally { $output.Dispose() }
$line = "$(Get-Digest $bytes)  $fileName"
[IO.File]::WriteAllText("$zip.sha256", "$line`n", $utf8)
Write-Output $line
