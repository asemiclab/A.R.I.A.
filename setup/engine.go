package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

func nodeOK(v string) bool {
	v = strings.TrimPrefix(v, "v")
	return semver.MatchString(v) && cmp(v, "20.12.0") >= 0
}

type Check struct {
	Label, Version string
	OK             bool
}

func preflight() ([]Check, bool) {
	dir, e := os.MkdirTemp("", "aria-check-")
	if e != nil {
		return nil, false
	}
	defer os.RemoveAll(dir)
	run := func(bin string, args ...string) string {
		ctx, cancel := context.WithTimeout(context.Background(), 9*time.Second)
		defer cancel()
		b, e := command(ctx, dir, bin, args...).Output()
		if e != nil {
			return ""
		}
		return strings.TrimSpace(string(b))
	}
	v := run("node", "--version")
	git := run("git", "--version")
	cod := run(codex(), "--version")
	ready := cod != "" && strings.Contains(run(codex(), "plugin", "marketplace", "--help"), "add") && strings.Contains(run(codex(), "plugin", "list", "--help"), "--json")
	ok := strings.HasPrefix(git, "git version ")
	return []Check{{"Codex CLI", cod, ready}, {"Node.js ≥ 20.12", v, nodeOK(v)}, {"Git", git, ok}}, ready && nodeOK(v) && ok
}
func atomicFile(path string, b []byte, mode os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	f, e := os.CreateTemp(filepath.Dir(path), ".aria-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(b); e == nil {
		e = f.Chmod(mode)
	}
	if c := f.Close(); e == nil {
		e = c
	}
	if e != nil {
		return e
	}
	return os.Rename(f.Name(), path)
}
func previous(home string) (bundle, error) {
	b, e := os.ReadFile(filepath.Join(base(home), "previous"))
	if e != nil {
		return bundle{}, e
	}
	if !regexp.MustCompile("^[0-9.]+-[0-9a-f]{64}$").Match(b) {
		return bundle{}, fmt.Errorf("invalid backup")
	}
	p, e := readBundle(filepath.Join(base(home), string(b)))
	if e == nil && key(p) != string(b) {
		return bundle{}, fmt.Errorf("backup changed")
	}
	return p, e
}
func removeCurrent(home string, p plugin) error {
	if p.Version != "" {
		if _, e := cli(home, "remove", id); e != nil {
			return e
		}
	}
	if p.Root != "" {
		_, e := cli(home, "marketplace", "remove", "aria-dev")
		return e
	}
	return nil
}
func activate(home string, p bundle) error {
	if _, e := cli(home, "marketplace", "add", source(home, p)); e != nil {
		return e
	}
	if _, e := cli(home, "add", id); e != nil {
		return e
	}
	got, e := installed(home)
	if e != nil {
		return e
	}
	if got.Version != p.Version || !got.Enabled {
		return fmt.Errorf("plugin inactive")
	}
	return compareDir(cache(home, p.Version), p.Files)
}
func apply(home string, p bundle, expected plugin, rollbackID string) error {
	return applyWithActivation(home, p, expected, rollbackID, activate)
}
func applyWithActivation(home string, p bundle, expected plugin, rollbackID string, activateTarget func(string, bundle) error) error {
	if !filepath.IsAbs(home) {
		return fmt.Errorf("CODEX_HOME must be absolute")
	}
	if e := os.MkdirAll(base(home), 0700); e != nil {
		return e
	}
	lock := filepath.Join(base(home), ".install-lock")
	if e := os.Mkdir(lock, 0700); e != nil {
		return fmt.Errorf("installation locked: %w", e)
	}
	defer os.Remove(lock)
	// Another wizard may have committed while this one was downloading.
	before, e := installed(home)
	if e != nil {
		return e
	}
	if before != expected {
		return fmt.Errorf("profile changed")
	}
	if rollbackID != "" {
		backup, err := previous(home)
		if err != nil || key(backup) != rollbackID || key(p) != rollbackID {
			return fmt.Errorf("backup changed")
		}
	}
	// Shared across versions. Never stage, replace or remove user teams.
	library := filepath.Join(home, "a.r.i.a._skills")
	if err := os.Mkdir(library, 0700); err != nil && !os.IsExist(err) {
		return err
	}
	if info, err := os.Lstat(library); err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("invalid team library at %s", library)
	}
	if e = stage(home, p); e != nil {
		return e
	}
	var old bundle
	if before.Root != "" {
		if before.Version == "" || !before.Enabled {
			return fmt.Errorf("aria-dev already configured without active A.R.I.A.")
		}
		old, e = readBundle(cache(home, before.Version))
		if e != nil {
			return fmt.Errorf("cannot back up installed plugin: %w", e)
		}
		if old.Version != before.Version {
			return fmt.Errorf("cache version mismatch")
		}
		if key(p) == key(old) {
			return nil
		}
		if e = stage(home, old); e != nil {
			return e
		}
	}
	if e = removeCurrent(home, before); e == nil {
		e = activateTarget(home, p)
	}
	// Commit the rollback selection only after successful activation. A failed
	// pointer write follows the same recovery path as a failed activation.
	if e == nil && old.Version != "" {
		e = atomicFile(filepath.Join(base(home), "previous"), []byte(key(old)), 0600)
	}
	if e == nil {
		return nil
	}
	failed := e
	current, e := installed(home)
	if e == nil && current.Root != "" && current.Root != before.Root && !samePath(current.Root, source(home, p)) {
		return fmt.Errorf("%w (marketplace changed)", failed)
	}
	if e == nil && current.Version != "" && current.Version == before.Version && compareDir(cache(home, before.Version), old.Files) == nil {
		return failed
	}
	if e == nil {
		e = removeCurrent(home, current)
	}
	if e == nil && old.Version != "" {
		e = activate(home, old)
	}
	if e != nil {
		return fmt.Errorf("%v / recovery: %w", failed, e)
	}
	return fmt.Errorf("%w (rolled back)", failed)
}
func samePath(a, b string) bool {
	x, e := os.Stat(a)
	if e != nil {
		return false
	}
	y, e := os.Stat(b)
	return e == nil && os.SameFile(x, y)
}
func manager() string {
	if runtime.GOOS == "darwin" {
		home, _ := os.UserHomeDir()
		return filepath.Join(home, "Applications", "A.R.I.A. Setup.app")
	}
	return filepath.Join(os.Getenv("LOCALAPPDATA"), "Asemic Lab", "ARIA", "ARIA-Setup.exe")
}
func matchingFiles(src, dest string, paths []string) bool {
	for _, name := range paths {
		a, b := filepath.Join(src, name), filepath.Join(dest, name)
		info, e := os.Stat(a)
		if e != nil {
			return false
		}
		other, e := os.Lstat(b)
		if e != nil || !other.Mode().IsRegular() || other.Size() != info.Size() {
			return false
		}
		x, e := os.ReadFile(a)
		if e != nil {
			return false
		}
		y, e := os.ReadFile(b)
		if e != nil || hash(x) != hash(y) {
			return false
		}
	}
	return true
}
func saveManager() error {
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	dest := manager()
	if !filepath.IsAbs(dest) {
		return fmt.Errorf("manager path unavailable")
	}
	src := exe
	paths := []string{""}
	if runtime.GOOS == "darwin" {
		src = filepath.Dir(filepath.Dir(filepath.Dir(exe)))
		paths = []string{"Contents/Info.plist", "Contents/Resources/ARIA.icns", "Contents/MacOS/ARIA-Setup"}
	}
	if samePath(src, dest) {
		return nil
	}
	if matchingFiles(src, dest, paths) {
		return nil
	}
	// Replace only the known Windows 3.1.0, 3.2.0 and 3.3.0 managers. Preserve custom copies.
	if info, err := os.Lstat(dest); err == nil {
		if runtime.GOOS == "windows" && info.Mode().IsRegular() && (info.Size() == 8282112 || info.Size() == 8283648 || info.Size() == 8375808 || info.Size() == 8402944) {
			old, err := os.ReadFile(dest)
			if err == nil && (hash(old) == "9b9b9102ce531dd783f2deb7afb349aaeb3ece9db962de0e786624b1d86e8113" ||
				hash(old) == "b9917ee04b875aceadf3983eefd204ff2d99b67f17fb44c81c09a914bafad6b4" ||
				hash(old) == "586291a98c088d4517de8f7f588a120e8fa38bc1cd638a46480e9359f13620eb" ||
				hash(old) == "da7dbb3a5c907a7d3710d8df352d60a2c0b1a7c2308b382023f5dd2a2dacc95a") {
				next, err := os.ReadFile(src)
				if err != nil {
					return err
				}
				return atomicFile(dest, next, 0700)
			}
		}
		return fmt.Errorf("existing setup retained: %s", dest)
	}
	if e = os.MkdirAll(filepath.Dir(dest), 0700); e != nil {
		return e
	}
	temp, e := os.MkdirTemp(filepath.Dir(dest), ".aria-copy-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(temp)
	for _, n := range paths {
		b, e := os.ReadFile(filepath.Join(src, n))
		if e != nil {
			return e
		}
		mode := os.FileMode(0600)
		if n == "" || strings.HasSuffix(n, "ARIA-Setup") {
			mode = 0700
		}
		if e = atomicFile(filepath.Join(temp, "copy", n), b, mode); e != nil {
			return e
		}
	}
	return os.Rename(filepath.Join(temp, "copy"), dest)
}
