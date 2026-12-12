#requires -Version 7.2
param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$folder=[IO.Path]::GetFullPath($Destination)
if(Test-Path -LiteralPath $folder){throw 'Use an empty new destination'}
$target=New-Item -ItemType Directory -Path $folder
$build=Join-Path $root 'scripts/package-local.ps1'
& $build -OutputDirectory $target.FullName
& $build -OutputDirectory "$folder/repeat"
$zip=Get-Item "$folder/aria-3.0.0.zip"
$hash=(Get-FileHash $zip).Hash
if((Get-FileHash "$folder/repeat/$($zip.Name)").Hash -ne $hash){throw 'Packages differ'}
if((Get-Content "$zip.sha256") -cne "$($hash.ToLowerInvariant())  $($zip.Name)"){throw 'Wrong checksum sidecar'}
$dir="$folder/payload"
[IO.Compression.ZipFile]::ExtractToDirectory($zip.FullName,$dir)
$expected=@('package.json')+@(Get-Content "$root/scripts/local-package-files.txt")
$listed=@()
foreach($line in Get-Content "$dir/SHA256SUMS"){
 if($line -cnotmatch '^([a-f0-9]{64})  (.+)$'){throw 'Bad manifest'}
 $name=$Matches[2];$listed+=$name
 if($name -cnotin $expected -or (Get-FileHash -LiteralPath "$dir/$name").Hash -ne $Matches[1]){throw $name}
}
if(Compare-Object $expected $listed -CaseSensitive){throw 'Contents differ'}
$files=@(Get-ChildItem -LiteralPath $dir -File -Recurse -Force)
if($files.Count -ne $expected.Count+1){throw 'Unexpected file'}
foreach($p in $listed){
 if($p -match '(^|/)(tests|node_modules|\.git|\.aria|dist)(/|$)|\.(log|env|zip)$'){throw "Unexpected $p"}
 if($p -ne 'package.json' -and (Get-FileHash "$root/$p").Hash -ne (Get-FileHash "$dir/$p").Hash){throw "Source mismatch $p"}
}
if(@($listed -cmatch '^skills/[^/]+/SKILL.md$').Count -ne 15){throw 'Catalog'}
foreach($name in 'LICENSE','NOTICE','README.md','assets/mark.svg'){if($name -cnotin $listed){throw $name}}
if((Get-FileHash "$dir/LICENSE").Hash -ne 'CFC7749B96F63BD31C3C42B5C471BF756814053E847C10F3EB003417BC523D30'){throw 'License'}
foreach($cmd in 'skills/using-aria/scripts/memory.mjs','skills/verification-before-completion/scripts/acceptance.mjs'){
 $help=node "$dir/$cmd" --help
 if($LASTEXITCODE -or !($help -match '3\.0\.0')){throw $cmd}
}
"PASS $($files.Count) entries, $($listed.Count) hashes, $($zip.Length) bytes"
