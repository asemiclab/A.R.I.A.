# Run isolated inference with optional skill texts. No tools or plugins are executed.
param([Parameter(Mandatory)][string]$Upstream,[Parameter(Mandatory)][string]$Output,
 [ValidateSet('clean','superpowers','aria')][string[]]$Arms=@('clean','superpowers','aria'),
 [int]$First=1,[int]$Last=5,[switch]$Matrix,[string]$Model='')
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$src=(Resolve-Path $Upstream).Path
if((git -C $src rev-parse 'v7.0.2^{}') -ne '22f0b463e7a5e579904dd6211a520321035526f7'){throw 'unexpected reference'}
$dest=[IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($Output)).FullName
$cli=Get-Command codex.cmd -ErrorAction SilentlyContinue
if(!$cli){$cli=Get-Command codex}
$ver=& $cli.Source --version
$flags=@('exec','--ignore-user-config','--ephemeral','--skip-git-repo-check','--sandbox','read-only','--enable','skip_host_skill_discovery')
foreach($off in 'apps','plugins','hooks','memories','shell_tool','unified_exec','multi_agent','computer_use','in_app_browser'){
 $flags+=@('--disable',$off)
}
if($Model){$flags+=@('--model',$Model)}
$flags+=@('-c','project_doc_max_bytes=0','-c','model_reasoning_effort="low"','-c','web_search="disabled"','-c','skills.include_instructions=false','--json','-')
$all=@(git -C $src ls-tree -r --name-only v7.0.2 | Where-Object {$_ -match '^skills/[^/]+/SKILL.md$'})
if($all.Count -ne 15){throw 'bad catalog'}
foreach($index in $First..$Last){
 for($i=0;$i -lt $Arms.Count;$i++){
  $arm=$Arms[($index-1+$i)%$Arms.Count]
  $kind=if($Matrix){'tasks'}else{'rates'}
  $base=Join-Path $dest "$kind-$index-$arm"
  if(Test-Path "$base.jsonl"){throw "Existing evidence $base"}
  $parts=@()
  if($arm -ne 'clean'){
   foreach($p in $all){
    if(!$Matrix -and $p -notmatch 'test-driven-development|verification-before-completion'){continue}
    if($arm -eq 'aria'){
      $parts+=[IO.File]::ReadAllText((Join-Path $root ($p.Replace('superpowers','aria')))).Trim()
    }else{
      $lines=git -C $src show "v7.0.2:$p"
      if($LASTEXITCODE){throw $p}
      $parts+=($lines -join "`n").Trim()
    }
   }
  }
  $task=[IO.File]::ReadAllText("$PSScriptRoot/$kind.txt").Trim()
  $text=(@('Reference skills follow. Work on the final user ticket only. No tools or delegation. Respect the output format.')+$parts+@('USER TICKET',$task)) -join "`n`n"
  $watch=[Diagnostics.Stopwatch]::StartNew()
  $text | & $cli.Source @flags 1> "$base.jsonl" 2> "$base.err"
  $code=$LASTEXITCODE
  $elapsed=$watch.ElapsedMilliseconds
  $hash={param($s)[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($s)))}
  @{arm=$arm;run=$index;kind=$kind;version=$ver;model=if($Model){$Model}else{'CLI default'};elapsedMs=$elapsed;exit=$code;promptHash=(&$hash $text);taskHash=(&$hash $task);skills=$parts.Count}|ConvertTo-Json|Set-Content "$base.meta.json" -Encoding utf8
  "$kind $arm $index exit=$code ms=$elapsed"
  if($code){throw "CLI failed, see $base"}
 }
}
