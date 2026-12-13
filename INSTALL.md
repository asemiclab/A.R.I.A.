# A.R.I.A. 3.1.0 RC6 · Installation

[Downloads](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.1.0-rc.6) · [Checksums](https://github.com/asemiclab/A.R.I.A./releases/download/v3.1.0-rc.6/SHA256SUMS.txt)

Open the installer for your platform. Extract the archive first if needed. The local browser wizard checks Codex CLI, Git and Node.js 20.12+, then offers to enable the plugin. Restart Codex, review the three commands in Hooks and approve them if trusted. Start a fresh chat. Reopen setup to check for updates or roll back.

Check CODEX_HOME before confirming. The default is ~/.codex. Setup is saved in %LOCALAPPDATA%/Asemic Lab/ARIA/ARIA-Setup.exe or ~/Applications/A.R.I.A. Setup.app. Reopening checks GitHub for updates. Downloads require approval. Installers lack publisher signatures. Native macOS testing is pending.

[Overview](README.md) · [Русский](INSTALL.ru.md)

Use Windows, Git, Node.js 20.12 or newer and a Codex CLI that supports plugins. Node.js 24+ is recommended for the optional SQLite FTS5 search. No npm install is needed. A separate Claude manifest is included. This candidate was tested with Codex on Windows.

## Verify the package

Download the ZIP and its checksum from the same trusted release or local handoff. From their directory run the following in PowerShell.

```powershell
$zip = 'aria-3.1.0.zip'
$expected = (Get-Content "$zip.sha256" -Raw).Split(' ')[0]
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $expected) { throw 'Checksum mismatch' }
$path = Join-Path $HOME 'Tools/aria-3.1.0'
if (Test-Path $path) { throw 'Choose a new directory' }
[IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path $zip).Path, $path)
```

Keep the installation directory. The two hidden marketplace folders and the skills belong at its root. If you have the source tree instead, set `$path` to the absolute path of that tree.

## Try a separate profile

```powershell
$env:CODEX_HOME = Join-Path $HOME '.codex-aria-trial'
codex plugin marketplace add $path
codex plugin add aria@aria-dev
codex plugin list
```

The variable applies only to this shell and its children. The profile may need its own login. Do not copy credentials. Confirm that aria@aria-dev is enabled at 3.1.0. Before trusting hooks, review [the three commands](skills/using-aria/scripts/codex-hooks.json) and [the handler](skills/using-aria/scripts/codex-memory.mjs). An update can require renewed trust. Start a fresh chat after installation.

## Upgrade and rollback

In your usual profile, record the old marketplace path or revision. Back up the ARIA installation, project bindings and Codex configuration in a private location. Keep the old source. If aria-dev already uses the previous version, run `codex plugin marketplace remove aria-dev` and add the new source using the two add commands above. To roll back, repeat with the saved source. Keep project journals. Close the trial shell to return to the original profile.

## First check

In a Git repository with a recorded checkpoint, ask what was last verified. Confirm the ID, revision and status against `memory.mjs context`. An empty repository has no remembered tasks. See the [examples](examples/README.md) and [privacy notes](SECURITY.md).
