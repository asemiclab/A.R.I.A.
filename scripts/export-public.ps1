#requires -Version 7.2
# Export the committed tree only. Never push a development branch with private history.
param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$target=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
if(Test-Path -LiteralPath $target){throw 'Use a new destination'}
$tree=git -C $root rev-parse --verify 'HEAD^{tree}'
if($LASTEXITCODE -ne 0){throw 'Missing source tree'}
$paths=git -C $root -c core.quotepath=false ls-tree -r --name-only $tree
if($LASTEXITCODE -ne 0 -or !$paths){throw 'Cannot list source tree'}
foreach($path in $paths){
    if($path -match '(^|/)(profiles|a\.r\.i\.a\._skills|\.aria(-private|-data|-runtime)?|\.git|dist|node_modules)(/|$)|\.(zip|exe|log|jsonl)$'){
        throw "Private or generated path in source tree: $path"
    }
    if($path -match '\.json$'){
        $json=git -C $root show "$($tree):$path"
        if($LASTEXITCODE -ne 0){throw "Cannot inspect $path"}
        $raw=$json -join [Environment]::NewLine
        if($raw -match '"teamId"\s*:\s*"' -and $raw -match '"specializations"\s*:\s*\['){
            throw "Team profile in source tree: $path"
        }
    }
}
$null=New-Item -ItemType Directory -Path $target
$out=Join-Path $target 'Source-3.3.0.zip'
git -C $root archive --format=zip --mtime=2000-01-01T00:00:00Z --output=$out $tree
if($LASTEXITCODE -ne 0){throw 'Source export failed'}
$hash=(Get-FileHash -LiteralPath $out).Hash.ToLowerInvariant()
"$hash  Source-3.3.0.zip" | Set-Content -LiteralPath "$out.sha256" -Encoding ascii
Write-Output $hash
