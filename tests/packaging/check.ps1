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
$zip=Get-Item "$folder/aria-3.2.0.zip"
$hash=(Get-FileHash $zip).Hash
if((Get-FileHash "$folder/repeat/$($zip.Name)").Hash -ne $hash){throw 'Packages differ'}
if([IO.File]::ReadAllText("$zip.sha256") -cne "$($hash.ToLowerInvariant())  $($zip.Name)`n"){throw 'Wrong checksum sidecar'}
$expected=@('package.json')+@(Get-Content "$root/scripts/local-package-files.txt")
$declared=[string[]]($expected+@('SHA256SUMS'))
if($declared.Count -ne 56){throw 'Wrong inventory size'}
[Array]::Sort($declared,[StringComparer]::Ordinal)
function Assert-AriaZipMembers([IO.Compression.ZipArchive]$Archive) {
 $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
 foreach($entry in $Archive.Entries){
  $path=$entry.FullName
  if(!$entry.Name -or $path.EndsWith('/')){throw 'Directory entry'}
  if(!$seen.Add($path)){throw 'Duplicate entry'}
  if($path -cnotmatch '^[A-Za-z0-9._/-]+$' -or $path -match '(^|/)\.{0,2}(/|$)'){throw 'Invalid entry path'}
  if($path -cnotin $declared){throw 'Undeclared entry'}
 }
 if($Archive.Entries.Count -ne $declared.Count){throw 'Missing entry'}
 for($i=0;$i -lt $declared.Count;$i++){
  $entry=$Archive.Entries[$i]
  if(![StringComparer]::Ordinal.Equals($entry.FullName,$declared[$i])){throw 'Wrong entry order'}
  $stream=$entry.Open()
  try{$executable=($stream.ReadByte() -eq 35 -and $stream.ReadByte() -eq 33)}finally{$stream.Dispose()}
  $mode=if($executable){0x81ed0000}else{0x81a40000}
  if($entry.ExternalAttributes -ne $mode){throw "Wrong mode $($entry.FullName)"}
 }
}
$archive=[IO.Compression.ZipFile]::OpenRead($zip.FullName)
try{Assert-AriaZipMembers $archive}finally{$archive.Dispose()}
# Mutate only in-memory copies. Each must fail for the intended reason.
foreach($case in @('Directory entry','Duplicate entry','Undeclared entry','Missing entry','Invalid entry path')){
 $buffer=[IO.MemoryStream]::new()
 try{
  $buffer.Write([IO.File]::ReadAllBytes($zip.FullName))
  $buffer.Position=0
  $mutant=[IO.Compression.ZipArchive]::new($buffer,'Update',$true)
  try{
   switch($case){
    'Directory entry'  {[void]$mutant.CreateEntry('skills/using-aria/scripts/')}
    'Duplicate entry'  {[void]$mutant.CreateEntry('SHA256SUMS')}
    'Undeclared entry' {[void]$mutant.CreateEntry('extra.txt')}
    'Missing entry'    {$mutant.GetEntry('SHA256SUMS').Delete()}
    'Invalid entry path' {[void]$mutant.CreateEntry('../extra.txt')}
   }
  }finally{$mutant.Dispose()}
  $buffer.Position=0
  $copy=[IO.Compression.ZipArchive]::new($buffer,'Read',$true)
  $reason=''
  try{Assert-AriaZipMembers $copy}catch{$reason=$_.Exception.Message}finally{$copy.Dispose()}
  if($reason -cne $case){throw "Archive control failed ($case) $reason"}
 }finally{$buffer.Dispose()}
}
'PASS exact raw ZIP membership and five archive controls'
$dir="$folder/payload"
[IO.Compression.ZipFile]::ExtractToDirectory($zip.FullName,$dir)
$metadata=(Get-Content "$root/package.json" -Raw|ConvertFrom-Json|Select-Object name,version,type|ConvertTo-Json -Compress)
if([IO.File]::ReadAllText("$dir/package.json") -cne "$metadata`n"){throw 'Unexpected runtime package metadata'}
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
 if($p -match '(^|/)(tests|node_modules|\.git|\.aria|dist|profiles|a\.r\.i\.a\._skills|\.aria-private)(/|$)|\.(log|env|zip)$'){throw "Unexpected $p"}
 $source = if ($p -ceq 'README.md') { 'packaging/plugin-readme.md' } else { $p }
 if($p -ne 'package.json' -and (Get-FileHash "$root/$source").Hash -ne (Get-FileHash "$dir/$p").Hash){throw "Source mismatch $p"}
}
if(@($listed -cmatch '^skills/[^/]+/SKILL.md$').Count -ne 16){throw 'Catalog'}
foreach($name in 'LICENSE','NOTICE','README.md','assets/mark.svg'){if($name -cnotin $listed){throw $name}}
if((Get-FileHash "$dir/LICENSE").Hash -ne 'CFC7749B96F63BD31C3C42B5C471BF756814053E847C10F3EB003417BC523D30'){throw 'License'}
foreach($cmd in 'skills/using-aria/scripts/memory.mjs','skills/verification-before-completion/scripts/acceptance.mjs'){
 $help=node "$dir/$cmd" --help
 if($LASTEXITCODE -or !($help -match '3\.2\.0')){throw $cmd}
}
"PASS $($files.Count) entries, $($listed.Count) hashes, $($zip.Length) bytes"
