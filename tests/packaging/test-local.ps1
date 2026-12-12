#requires -Version 7.2
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path (Split-Path $PSScriptRoot)
$build = Join-Path $root 'scripts/package-local.ps1'
$work = Join-Path $PSScriptRoot ("test " + [guid]::NewGuid().ToString('N'))

function Read-Metadata($relative) {
    Get-Content -Raw -LiteralPath (Join-Path $root $relative) | ConvertFrom-Json
}

$version = (Read-Metadata 'package.json').version
$files = (Read-Metadata '.version-bump.json').files
if ($files.Count -ne 12) { throw 'Expected 12 versioned manifests' }
foreach ($file in $files) {
    if ($file.path.EndsWith('.yaml')) {
        $yaml = Get-Content -Raw -LiteralPath (Join-Path $root $file.path)
        if ($yaml -notmatch "(?m)^version: $([regex]::Escape($version))\s*$") { throw $file.path }
    } else {
        $item = Read-Metadata $file.path
        foreach ($part in $file.field.Split('.')) {
            if ($part -eq '0') { $item = $item[0] } else { $item = $item.$part }
        }
        if ($item -cne $version) { throw $file.path }
    }
}

try {
    & $build -OutputDirectory $work
    & $build -OutputDirectory "$work/repeat"
    $zip = "$work/aria-$version.zip"
    $sha = (Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant()
    if ($sha -ne (Get-FileHash -LiteralPath "$work/repeat/aria-$version.zip").Hash) {
        throw 'Second build differs'
    }
    if ((Get-Content -Raw -LiteralPath "$zip.sha256").TrimEnd() -cne "$sha  aria-$version.zip") {
        throw 'Bad archive checksum file'
    }

    $out = "$work/unpacked"
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $out)
    $paths = @(Get-ChildItem -LiteralPath $out -Force -File -Recurse | ForEach-Object {
        [IO.Path]::GetRelativePath($out, $_.FullName).Replace('\', '/')
    })
    if (@($paths -cmatch '^skills/[^/]+/SKILL.md$').Count -ne 15) { throw 'Expected 15 skills' }
    if ($paths -match '^(docs|tests|scripts|\.github)/|(^|/)(node_modules|__pycache__)/|\.log$') {
        throw 'Unexpected development files'
    }
    foreach ($path in '.codex-plugin/plugin.json', '.agents/plugins/marketplace.json',
                      '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json',
                      'hooks/hooks.json', 'hooks/session-start', 'hooks/run-hook.cmd',
                      'assets/app-icon.png', 'assets/aria-small.svg', 'README.md', 'LICENSE',
                      'skills/using-aria/references/project-memory.md',
                      'skills/using-aria/scripts/memory.mjs',
                      'skills/using-aria/scripts/codex-hooks.json',
                      'skills/using-aria/scripts/codex-memory.mjs',
                      'skills/using-aria/scripts/actor.mjs',
                      'skills/using-aria/scripts/coordination.mjs',
                      'skills/using-aria/scripts/memory-store.mjs',
                      'skills/using-aria/scripts/decisions.mjs',
                      'skills/using-aria/scripts/tasks.mjs',
                      'skills/verification-before-completion/references/acceptance.md',
                      'skills/verification-before-completion/scripts/acceptance.mjs') {
        if ($paths -cnotcontains $path) { throw "Missing $path" }
    }
    $runtime = 'skills/verification-before-completion/scripts'
    foreach ($module in Get-ChildItem -LiteralPath "$root/$runtime" -File -Filter '*.mjs') {
        if ($paths -cnotcontains "$runtime/$($module.Name)") { throw "Missing $($module.Name)" }
    }
    $help = node "$out/$runtime/acceptance.mjs" --help
    if ($LASTEXITCODE -ne 0 -or -not ($help -match [regex]::Escape($version))) {
        throw 'Packaged acceptance CLI failed to load or reported the wrong version'
    }
    $project = New-Item -ItemType Directory -Path "$work/empty project"
    git -C $project.FullName init --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Failed to initialize the smoke test project' }
    Push-Location -LiteralPath $project.FullName
    try {
        $memory = "$out/skills/using-aria/scripts/memory.mjs"
        $memoryHelp = node $memory --help
        if ($LASTEXITCODE -ne 0 -or -not ($memoryHelp -match [regex]::Escape($version))) {
            throw 'Packaged memory CLI failed to report the package version'
        }
        $context = node $memory context
        if ($LASTEXITCODE -ne 0) { throw 'Packaged memory CLI failed to load' }
        $parsed = $context | ConvertFrom-Json
        if ($parsed.decisions -isnot [array] -or $parsed.decisions.Count -ne 0 -or
            $parsed.tasks -isnot [array] -or $parsed.tasks.Count -ne 0) {
            throw 'Unexpected memory in a fresh project'
        }
        if (Test-Path -LiteralPath 'docs/aria/memory') { throw 'Reading context created a journal' }
    } finally { Pop-Location }
    if ((Test-Path -LiteralPath "$root/CLAUDE.md") -ne ($paths -ccontains 'CLAUDE.md')) {
        throw 'CLAUDE.md presence differs from source'
    }
    $entries = Get-Content -LiteralPath "$out/SHA256SUMS"
    if ($paths.Count -ne $entries.Count + 1) { throw 'Incorrect manifest length' }
    $seen = @{}
    foreach ($line in $entries) {
        if ($line -cnotmatch '^([a-f0-9]{64})  (.+)$') { throw $line }
        $path = $Matches[2]
        if ($seen.ContainsKey($path) -or $path -eq 'SHA256SUMS') { throw $path }
        $seen[$path] = $true
        if ((Get-FileHash -LiteralPath "$out/$path").Hash -ne $Matches[1]) { throw $line }
        if ($path -ne 'package.json' -and (Get-FileHash -LiteralPath "$root/$path").Hash -ne $Matches[1]) {
            throw "Source differs from packaged bytes: $path"
        }
        if ($path -match '^(LICENSE|skills/(executing-plans|subagent-driven-development)/scripts/[^./]+)$|\.(html|cjs|dot)$' -and
            [IO.File]::ReadAllText("$out/$path").Contains("`r`n")) {
            throw "Expected LF checkout for portable file: $path"
        }
    }
    Write-Output "PASS $($entries.Count) files verified, two identical archives"
} finally {
    if ((Split-Path $work) -eq $PSScriptRoot -and (Test-Path -LiteralPath $work)) {
        Remove-Item -Recurse -Force -LiteralPath $work
    }
}
