package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A Windows Codex child can briefly retain its working directory after exit.
// Retry cleanup of this test's own directory only. Keep the final cleanup
// check in testing.T and fail explicitly if the lock does not clear.
func fixtureDir(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	t.Cleanup(func() {
		deadline := time.Now().Add(8 * time.Second)
		for {
			err := os.RemoveAll(root)
			if err == nil {
				return
			}
			if time.Now().After(deadline) {
				t.Fatalf("fixture cleanup %s: %v", root, err)
			}
			time.Sleep(150 * time.Millisecond)
		}
	})
	return root
}

func TestDependencies(t *testing.T) {
	for version, ok := range map[string]bool{"v20.11.99": false, "v20.12.0": true, "v22.1.0": true, "v18.0.0": false, "not node": false} {
		if nodeOK(version) != ok {
			t.Errorf("node %s eligibility should be %t", version, ok)
		}
	}
}
func TestUpdate(t *testing.T) {
	raw, _ := json.Marshal(map[string]any{"tag_name": "v3.3.1", "assets": []any{map[string]any{"name": "aria-3.3.1.zip", "digest": "sha256:" + strings.Repeat("3", 64), "browser_download_url": "https://github.com/asemiclab/A.R.I.A./releases/download/v3.3.1/aria-3.3.1.zip"}}})
	if a, e := selectRelease(raw, "3.1.0", false); e != nil || a.Version != "3.3.1" {
		t.Fatalf("new release %v %v", a, e)
	}
	if a, _ := selectRelease(raw, "3.3.1", false); a.Version != "" {
		t.Fatal("reinstall")
	}
	if a, _ := selectRelease(raw, "3.10.0", false); a.Version != "" {
		t.Fatal("downgrade")
	}
	for _, q := range []string{"evil.invalid", "github.com/other", "github.com/asemiclab/A.R.I.A./../../x"} {
		if a, _ := selectRelease(bytes.ReplaceAll(raw, []byte("github.com"), []byte(q)), "3.1.0", false); a.Version != "" {
			t.Fatal("accepted foreign update")
		}
	}
	for _, bad := range []string{"sha1:", "sha256:0"} {
		if a, _ := selectRelease(bytes.ReplaceAll(raw, []byte("sha256:"), []byte(bad)), "3.1.0", false); a.Version != "" {
			t.Fatal("invalid digest")
		}
	}
	for _, flag := range []string{"draft", "prerelease"} {
		if a, _ := selectRelease(append([]byte("{\""+flag+"\":true,"), raw[1:]...), "3.1.0", false); a.Version != "" {
			t.Fatal(flag)
		}
	}
}
func TestPackage(t *testing.T) {
	p, err := unpack(embedded, hash(embedded))
	if err != nil || p.Version != "3.3.1" {
		t.Fatal(err)
	}
	if _, err = unpack(embedded, strings.Repeat("0", 64)); err == nil {
		t.Fatal("digest not checked")
	}
	for _, bad := range []string{"../bad", "/root", "c:/x", "a\\b", "a/../b", "x:secret", "bin/file.", "aux.txt", "evil/./x"} {
		if safeName(bad) {
			t.Fatal(bad)
		}
	}
	for _, bad := range []string{"README.md", "readme.md", "../outside", "surprise.exe", "assets/mark.svg"} {
		var buf bytes.Buffer
		w := zip.NewWriter(&buf)
		for n, b := range p.Files {
			f, _ := w.Create(n)
			f.Write(b)
		}
		f, _ := w.Create(bad)
		f.Write([]byte("forged"))
		w.Close()
		if _, err := unpack(buf.Bytes(), hash(buf.Bytes())); err == nil {
			t.Fatal("accepted extra file", bad)
		}
	}
	p.Files["README.md"] = []byte("edit")
	if validate(p.Files) == nil {
		t.Fatal("manifest bypass")
	}
}
func TestWizard(t *testing.T) {
	h := newWizard("127.0.0.1:12345", "correct")
	for _, case_ := range []struct {
		path, host, token, origin string
		expected                  int
	}{
		{"/", "127.0.0.1:12345", "", "", 200}, {"/api/install", "127.0.0.1:12345", "bad", "", 403},
		{"/api/install", "127.0.0.1:12345", "correct", "http://other", 403},
		{"/api/install", "example.com", "correct", "", 403}, {"/api/install", "127.0.0.1:12345", "correct", "", 403}} {
		r := httptest.NewRequest(http.MethodGet, "http://"+case_.host+case_.path, nil)
		if case_.path != "/" {
			r.Method = http.MethodPost
		}
		r.Header.Set("X-Aria-Token", case_.token)
		r.Header.Set("Origin", case_.origin)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != case_.expected {
			t.Fatalf("%s: %d", case_.path, w.Code)
		}
	}
}
func TestWindowsIntegration(t *testing.T) {
	override = os.Getenv("ARIA_CODEX_BIN")
	defer func() { override = "" }()
	if checks, ok := preflight(); !ok {
		t.Fatalf("dependencies: %v", checks)
	}
	oldData, err := os.ReadFile(os.Getenv("ARIA_SETUP_LEGACY"))
	if err != nil {
		t.Fatal(err)
	}
	old, err := unpack(oldData, hash(oldData))
	if err != nil {
		t.Fatal(err)
	}
	next, err := unpack(embedded, hash(embedded))
	if err != nil {
		t.Fatal(err)
	}
	root := fixtureDir(t)
	home := filepath.Join(root, "профиль с пробелами")
	t.Setenv("CODEX_HOME", home)
	if err = os.MkdirAll(home, 0700); err != nil {
		t.Fatal(err)
	}
	keep := filepath.Join(home, "config.toml")
	os.WriteFile(keep, []byte("model = \"other\"\n"), 0600)
	before := filepath.Join(home, "aria-projects", "test.json")
	os.MkdirAll(filepath.Dir(before), 0700)
	os.WriteFile(before, []byte("keep"), 0600)
	for i, p := range []bundle{old, next, next, old} {
		t.Log("operation", i, p.Version)
		if i == 3 {
			p, err = previous(home)
			if err != nil || p.Version != "3.0.0" {
				t.Fatal("no rollback", err, p.Version)
			}
		}
		if err = installFixture(home, p); err != nil {
			t.Fatal(err)
		}
		got, err := installed(home)
		if err != nil || got.Version != p.Version || !got.Enabled {
			t.Fatal("missing installed plugin", got, err)
		}
		if err = compareDir(cache(home, p.Version), p.Files); err != nil {
			t.Fatal(err)
		}
		library := filepath.Join(home, "a.r.i.a._skills")
		entry := filepath.Join(library, "saved", "1.0.0.json")
		if i == 0 {
			if entries, err := os.ReadDir(library); err != nil || len(entries) != 0 {
				t.Fatal("expected empty private library on first install", err)
			}
			if err := os.Mkdir(filepath.Dir(entry), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(entry, []byte("user-owned"), 0600); err != nil {
				t.Fatal(err)
			}
		}
		if content, err := os.ReadFile(entry); err != nil || string(content) != "user-owned" {
			t.Fatal("profile lost during upgrade or rollback", err)
		}
		b, _ := os.ReadFile(before)
		c, _ := os.ReadFile(keep)
		if string(b) != "keep" || !strings.Contains(string(c), "other") {
			t.Fatal("user data changed")
		}
	}
	info, err := probeHooks(home)
	if err != nil || info.Hooks != 3 || info.Skills != 15 || skillCount(old) != 15 {
		t.Fatalf("hooks %v %v", info, err)
	}
	t.Logf("real Codex profile: %+v", info)
	// A rebranded build has the same semantic version. Recover the exact earlier bytes.
	original, err := os.ReadFile(os.Getenv("ARIA_SETUP_RC6"))
	if err != nil {
		t.Fatal(err)
	}
	first, err := unpack(original, "ca638d084db3219694fda725ad4f81c9abdc34aeac9ee3de84e498af7626e9ce")
	if err != nil {
		t.Fatal(err)
	}
	stableBytes, err := os.ReadFile(os.Getenv("ARIA_SETUP_ORIGINAL"))
	if err != nil {
		t.Fatal(err)
	}
	stable, err := unpack(stableBytes, "ac1c1323e1bd0548d0d8261e514fae9c6e1578ca9b747222bfbdd1cf08929278")
	if err != nil || first.Version != stable.Version || key(first) == key(stable) {
		t.Fatal("expected distinct candidate and stable builds", err)
	}
	for _, p := range []bundle{first, stable} {
		if err = installFixture(home, p); err != nil {
			t.Fatal(err)
		}
		if needsStable(home, p.Version, stable) != (key(p) == key(first)) {
			t.Fatal("stable upgrade offered to the wrong build")
		}
	}
	rollback, err := previous(home)
	if err != nil || key(rollback) != key(first) {
		t.Fatal("backup selection", err)
	}
	if err = installFixture(home, rollback); err != nil {
		t.Fatal(err)
	}
	if err = compareDir(cache(home, first.Version), first.Files); err != nil {
		t.Fatal(err)
	}
	t.Log("same-version rollback verified")
	for _, p := range []bundle{stable, next} {
		if err = installFixture(home, p); err != nil {
			t.Fatal(err)
		}
		if err = compareDir(cache(home, p.Version), p.Files); err != nil {
			t.Fatal(err)
		}
	}
	info, err = probeHooks(home)
	if err != nil || info.Hooks != 3 || info.Skills != 16 || skillCount(next) != 16 {
		t.Fatal("3.3.1 inventory", info, err)
	}
	rollback, err = previous(home)
	if err != nil || key(rollback) != key(stable) {
		t.Fatal("3.1.0 rollback unavailable", err)
	}
	if err = installFixture(home, rollback); err != nil {
		t.Fatal(err)
	}
	if err = compareDir(cache(home, stable.Version), stable.Files); err != nil {
		t.Fatal(err)
	}
	t.Log("3.1.0 Stable to 3.3.1 and back verified")
	prior, err := os.ReadFile(os.Getenv("ARIA_SETUP_STABLE"))
	if err != nil {
		t.Fatal(err)
	}
	previousStable, err := unpack(prior, "ce13b1e30c50214837d68377a94e50bc39579aaa9d8b49c53ff561769d21ef6d")
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range []bundle{previousStable, next} {
		if err = installFixture(home, p); err != nil {
			t.Fatal(err)
		}
		if err = compareDir(cache(home, p.Version), p.Files); err != nil {
			t.Fatal(err)
		}
	}
	rollback, err = previous(home)
	if err != nil || key(rollback) != key(previousStable) {
		t.Fatal("3.3.0 rollback unavailable", err)
	}
	if err = installFixture(home, rollback); err != nil {
		t.Fatal(err)
	}
	if err = compareDir(cache(home, previousStable.Version), previousStable.Files); err != nil {
		t.Fatal(err)
	}
	if content, err := os.ReadFile(filepath.Join(home, "a.r.i.a._skills", "saved", "1.0.0.json")); err != nil || string(content) != "user-owned" {
		t.Fatal("private team profile changed", err)
	}
	t.Log("3.3.0 Stable to 3.3.1 and back verified")
}

func TestPreserveRollbackOnFailure(t *testing.T) {
	home := filepath.Join(fixtureDir(t), "home")
	t.Setenv("CODEX_HOME", home)
	override = os.Getenv("ARIA_CODEX_BIN")
	defer func() { override = "" }()
	if err := os.MkdirAll(home, 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"ARIA_SETUP_ORIGINAL", "ARIA_SETUP_STABLE"} {
		b, err := os.ReadFile(os.Getenv(name))
		if err != nil {
			t.Fatal(err)
		}
		p, err := unpack(b, hash(b))
		if err != nil {
			t.Fatal(err)
		}
		if err = installFixture(home, p); err != nil {
			t.Fatal(err)
		}
	}
	prior, err := previous(home)
	if err != nil || prior.Version != "3.1.0" {
		t.Fatal("prior", err)
	}
	target, err := unpack(embedded, hash(embedded))
	if err != nil {
		t.Fatal(err)
	}
	before, err := installed(home)
	if err != nil || before.Version != "3.3.0" {
		t.Fatal("before", err)
	}
	// Fail both before activation and after the new version has been activated.
	for _, late := range []bool{false, true} {
		err = applyWithActivation(home, target, before, "", func(dir string, b bundle) error {
			if late {
				if err := activate(dir, b); err != nil {
					return err
				}
			}
			return errors.New("injected activation failure")
		})
		if err == nil || !strings.Contains(err.Error(), "injected activation failure") {
			t.Fatal(err)
		}
		current, err := installed(home)
		if err != nil || current != before || !current.Enabled {
			t.Fatal("recovery", err, current)
		}
		after, err := previous(home)
		if err != nil {
			t.Fatal(err)
		}
		t.Log("before rollback target", prior.Version, "after recovery", current.Version, "after rollback target", after.Version)
		if key(prior) != key(after) {
			t.Fatal("lost prior rollback target")
		}
	}
	if err = apply(home, prior, before, key(prior)); err != nil {
		t.Fatal(err)
	}
	got, err := installed(home)
	if err != nil || got.Version != "3.1.0" || !got.Enabled {
		t.Fatal("rollback failed", err)
	}
	if err = compareDir(cache(home, got.Version), prior.Files); err != nil {
		t.Fatal(err)
	}
}

func installFixture(home string, p bundle) error {
	current, err := installed(home)
	if err != nil {
		return err
	}
	return apply(home, p, current, "")
}

type fakeTransport func(*http.Request) (*http.Response, error)

func (f fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestVerifiedWizardUpdate(t *testing.T) {
	root := fixtureDir(t)
	home := filepath.Join(root, "profile")
	t.Setenv("CODEX_HOME", home)
	t.Setenv("LOCALAPPDATA", filepath.Join(root, "local"))
	t.Setenv("HOME", root)
	override = os.Getenv("ARIA_CODEX_BIN")
	defer func() { override = "" }()
	if err := os.MkdirAll(home, 0700); err != nil {
		t.Fatal(err)
	}
	old, err := os.ReadFile(os.Getenv("ARIA_SETUP_STABLE"))
	if err != nil {
		t.Fatal(err)
	}
	p, err := unpack(old, hash(old))
	if err != nil || p.Version != "3.3.0" {
		t.Fatal("wrong prior bundle", err)
	}
	if err := installFixture(home, p); err != nil {
		t.Fatal(err)
	}
	const host = "127.0.0.1:12345"
	h := newWizard(host, "test")
	var approved, scanID, backupID string
	call := func(action string) state {
		r := httptest.NewRequest(http.MethodPost, "http://"+host+"/api/"+action, nil)
		r.Header.Set("X-Aria-Token", "test")
		r.Header.Set("X-Aria-Offer", approved)
		r.Header.Set("X-Aria-Scan", scanID)
		r.Header.Set("X-Aria-Backup", backupID)
		r.Header.Set("Origin", "http://"+host)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		var s state
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &s) != nil {
			t.Fatal(action, w.Code, w.Body.String())
		}
		return s
	}
	// Stub only the transport. Exercise production URL selection, download, verification and installation.
	original := http.DefaultTransport
	defer func() { http.DefaultTransport = original }()
	const url = "https://github.com/asemiclab/A.R.I.A./releases/download/v3.3.1/aria-3.3.1.zip"
	for _, tc := range []struct {
		name, digest string
		data         []byte
		success      bool
	}{
		{"wrong hash", hash(embedded), old, false},
		{"wrong version", hash(old), old, false},
		{"verified", hash(embedded), embedded, true},
	} {
		count := 0
		advertised := tc.digest
		http.DefaultTransport = fakeTransport(func(r *http.Request) (*http.Response, error) {
			var raw []byte
			switch r.URL.String() {
			case "https://api.github.com/repos/asemiclab/A.R.I.A./releases/latest":
				raw, _ = json.Marshal(map[string]any{"tag_name": "v3.3.1", "assets": []any{map[string]string{
					"name": "aria-3.3.1.zip", "digest": "sha256:" + advertised, "browser_download_url": url}}})
			case url:
				count++
				raw = tc.data
			default:
				t.Errorf("unexpected request %s", r.URL)
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw)), Header: make(http.Header)}, nil
		})
		scan := call("check")
		scanID = scan.ScanID
		if s := scan; !s.Ready || s.Current != "3.3.0" || scanID == "" {
			t.Fatal(tc.name, s)
		}
		offer := call("latest")
		approved = offer.OfferID
		if approved != "3.3.1-"+tc.digest {
			t.Fatal("missing offer binding")
		}
		advertised = strings.Repeat("9", 64)
		other := call("latest")
		if other.OfferID == approved {
			t.Fatal("second tab should change the offer")
		}
		if stale := call("update"); stale.Error == "" || stale.Done || count != 0 {
			t.Fatal("stale confirmation downloaded", stale)
		}
		if got, err := installed(home); err != nil || got.Version != "3.3.0" {
			t.Fatal("stale confirmation changed profile")
		}
		advertised = tc.digest
		if s := call("latest"); s.Available != "3.3.1" || count != 0 {
			t.Fatal(tc.name, s, count)
		}
		s := call("update")
		if count != 1 || s.Done != tc.success || (s.Error == "") != tc.success {
			t.Fatal(tc.name, s, count)
		}
		want := p
		if tc.success {
			want, err = unpack(embedded, hash(embedded))
			if err != nil || s.Current != want.Version || s.ExpectedSkills != 16 {
				t.Fatal(err, s)
			}
		} else if _, err := os.Stat(cache(home, "3.3.1")); !os.IsNotExist(err) {
			t.Fatal("unverified cache written", err)
		}
		got, err := installed(home)
		if err != nil || got.Version != want.Version || !got.Enabled {
			t.Fatal(tc.name, err, got)
		}
		if err := compareDir(cache(home, want.Version), want.Files); err != nil {
			t.Fatal(err)
		}
		t.Log(tc.name, got.Version)
	}
	first := call("check")
	if !first.Ready || first.Previous != p.Version || first.BackupID != key(p) {
		t.Fatal(first)
	}
	scanID, backupID = first.ScanID, first.BackupID
	second := call("check")
	if second.ScanID == "" || second.ScanID == first.ScanID {
		t.Fatal("scan not renewed")
	}
	for _, action := range []string{"install", "update", "rollback"} {
		if stale := call(action); stale.Error != "setup changed, check again" || stale.Done {
			t.Fatal(action, stale)
		}
	}
	scanID = second.ScanID
	backupID = "3.0.0-other"
	if stale := call("rollback"); stale.Error != "backup changed, check again" || stale.Done {
		t.Fatal(stale)
	}
	if got, err := installed(home); err != nil || got.Version != "3.3.1" {
		t.Fatal("stale rollback changed profile")
	}
	backupID = second.BackupID
	result := call("rollback")
	if !result.Done || result.Current != p.Version || result.ExpectedSkills != skillCount(p) || result.Inventory == nil || result.Inventory.Skills != skillCount(p) {
		t.Fatal(result)
	}
	if err := compareDir(cache(home, p.Version), p.Files); err != nil {
		t.Fatal(err)
	}
	// A second installer commits after the wizard checks the profile, before apply takes its lock.
	staleProfile, err := installed(home)
	if err != nil || staleProfile.Version != p.Version {
		t.Fatal(err, staleProfile)
	}
	newer, err := unpack(embedded, hash(embedded))
	if err != nil {
		t.Fatal(err)
	}
	if err := installFixture(home, newer); err != nil {
		t.Fatal(err)
	}
	if err := apply(home, p, staleProfile, ""); err == nil || err.Error() != "profile changed" {
		t.Fatal("accepted stale profile", err)
	}
	latestProfile, err := installed(home)
	if err != nil || latestProfile.Version != newer.Version {
		t.Fatal(err, latestProfile)
	}
	if err := apply(home, p, latestProfile, key(newer)); err == nil || err.Error() != "backup changed" {
		t.Fatal("accepted stale backup", err)
	}
	if saved, err := previous(home); err != nil || key(saved) != key(p) {
		t.Fatal("rollback selection lost", err)
	}
	if err := compareDir(cache(home, newer.Version), newer.Files); err != nil {
		t.Fatal(err)
	}
}
