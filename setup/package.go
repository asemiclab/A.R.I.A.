package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

//go:embed payload.zip
var embedded []byte

const limit = 16 << 20

type bundle struct {
	Version string
	Files   map[string][]byte
}

func hash(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

var namePattern = regexp.MustCompile("^[A-Za-z0-9._/-]+$")
var device = regexp.MustCompile("(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])([.]|$)")

func safeName(s string) bool {
	if !fs.ValidPath(s) || !namePattern.MatchString(s) || len(s) > 220 {
		return false
	}
	for _, p := range strings.Split(s, "/") {
		if strings.HasSuffix(p, ".") || device.MatchString(p) {
			return false
		}
	}
	return true
}
func metadata(files map[string][]byte) (string, error) {
	var p struct{ Name, Version string }
	var m struct {
		Name    string
		Plugins []struct {
			Name   string
			Source struct{ Source, Path string }
		}
	}
	if json.Unmarshal(files[".codex-plugin/plugin.json"], &p) != nil || p.Name != "aria" || !semver.MatchString(p.Version) ||
		json.Unmarshal(files[".agents/plugins/marketplace.json"], &m) != nil || m.Name != "aria-dev" || len(m.Plugins) != 1 || m.Plugins[0].Name != "aria" || m.Plugins[0].Source.Source != "local" || m.Plugins[0].Source.Path != "./" {
		return "", fmt.Errorf("invalid A.R.I.A. metadata")
	}
	return p.Version, nil
}
func validate(files map[string][]byte) error {
	seen := map[string]bool{}
	for _, line := range strings.Split(strings.TrimSuffix(string(files["SHA256SUMS"]), "\n"), "\n") {
		digest, n, ok := strings.Cut(line, "  ")
		b, exists := files[n]
		if !ok || !exists || !safeName(n) || seen[strings.ToLower(n)] || strings.EqualFold(n, "SHA256SUMS") || hash(b) != digest {
			return fmt.Errorf("invalid SHA256SUMS entry %q", n)
		}
		seen[strings.ToLower(n)] = true
	}
	if len(files) != len(seen)+1 {
		return fmt.Errorf("unlisted file")
	}
	_, err := metadata(files)
	return err
}
func unpack(raw []byte, expected string) (bundle, error) {
	var p bundle
	if len(raw) > limit || hash(raw) != expected {
		return p, fmt.Errorf("ZIP SHA-256 mismatch")
	}
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return p, err
	}
	if len(z.File) > 512 {
		return p, fmt.Errorf("too many files")
	}
	p.Files = map[string][]byte{}
	left := int64(limit)
	for _, f := range z.File {
		if !safeName(f.Name) || !f.Mode().IsRegular() || p.Files[f.Name] != nil || f.UncompressedSize64 > uint64(left) {
			return p, fmt.Errorf("invalid ZIP entry %q", f.Name)
		}
		r, e := f.Open()
		if e != nil {
			return p, e
		}
		b, e := io.ReadAll(io.LimitReader(r, left+1))
		r.Close()
		if e != nil || int64(len(b)) > left {
			return p, fmt.Errorf("corrupt ZIP")
		}
		left -= int64(len(b))
		p.Files[f.Name] = b
	}
	if err = validate(p.Files); err == nil {
		p.Version, err = metadata(p.Files)
	}
	return p, err
}
func readBundle(dir string) (bundle, error) {
	p := bundle{Files: map[string][]byte{}}
	left := int64(limit)
	err := fs.WalkDir(os.DirFS(dir), ".", func(n string, d fs.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if d.IsDir() {
			return nil
		}
		info, e := d.Info()
		if e != nil {
			return e
		}
		if !safeName(n) || !info.Mode().IsRegular() || info.Size() > left || len(p.Files) >= 512 {
			return fmt.Errorf("unexpected file %s", n)
		}
		left -= info.Size()
		p.Files[n], e = os.ReadFile(filepath.Join(dir, n))
		return e
	})
	if err == nil {
		err = validate(p.Files)
	}
	if err == nil {
		p.Version, err = metadata(p.Files)
	}
	return p, err
}
func compareDir(dir string, f map[string][]byte) error {
	q, e := readBundle(dir)
	if e != nil {
		return e
	}
	if !bytes.Equal(q.Files["SHA256SUMS"], f["SHA256SUMS"]) {
		return fmt.Errorf("installed files differ from package")
	}
	return nil
}
func key(p bundle) string                 { return p.Version + "-" + hash(p.Files["SHA256SUMS"]) }
func base(home string) string             { return filepath.Join(home, "marketplaces", "aria") }
func source(home string, p bundle) string { return filepath.Join(base(home), key(p)) }
func stage(home string, p bundle) error {
	if err := validate(p.Files); err != nil {
		return err
	}
	if v, _ := metadata(p.Files); v != p.Version {
		return fmt.Errorf("version mismatch")
	}
	dst := source(home, p)
	if _, e := os.Lstat(dst); e == nil {
		return compareDir(dst, p.Files)
	}
	tmp, e := os.MkdirTemp(base(home), ".prepare-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(tmp)
	for n, b := range p.Files {
		f := filepath.Join(tmp, n)
		if e = os.MkdirAll(filepath.Dir(f), 0700); e != nil {
			return e
		}
		mode := os.FileMode(0600)
		if bytes.HasPrefix(b, []byte("#!")) {
			mode = 0700
		}
		if e = os.WriteFile(f, b, mode); e != nil {
			return e
		}
	}
	return os.Rename(tmp, dst)
}
