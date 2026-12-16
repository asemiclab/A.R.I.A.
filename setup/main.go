package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed index.html
var page []byte

//go:embed mark.svg
var logo []byte

const digest = "9b5014dd2032fc1198330537722159978bf75cbc7e5848ce0a9e3209dede5b86"

// A candidate and release can share a plugin version. Only a different build needs promotion.
func needsStable(home, current string, stable bundle) bool {
	return current == stable.Version && compareDir(cache(home, current), stable.Files) != nil
}

func homeDir() string {
	if dir := os.Getenv("CODEX_HOME"); dir != "" {
		return filepath.Clean(dir)
	}
	h, e := os.UserHomeDir()
	if e != nil {
		return ""
	}
	return filepath.Join(h, ".codex")
}

func skillCount(p bundle) int {
	count := 0
	for name := range p.Files {
		if strings.HasPrefix(name, "skills/") && strings.Count(name, "/") == 2 && strings.HasSuffix(name, "/SKILL.md") {
			count++
		}
	}
	return count
}

type state struct {
	OfferID, ScanID, BackupID                                   string
	ExpectedSkills                                              int
	Home, Manager, Current, Previous, Error, Warning, Available string
	Checks                                                      []Check
	Ready, Done, Embedded, Active                               bool
	Inventory                                                   *Info
}

var quit = make(chan struct{}, 1)

func newWizard(host, token string) http.Handler {
	var mu sync.Mutex
	home := homeDir()
	p, parseErr := unpack(embedded, digest)
	var before plugin
	var backup bundle
	var offer Release
	var ready bool
	var scanID string
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		deny := func() { http.Error(w, "Forbidden", 403) }
		if r.Host != host {
			deny()
			return
		}
		if r.Method == "GET" && r.URL.Path == "/" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(page)
			return
		}
		if r.Method == "GET" && r.URL.Path == "/mark.svg" {
			w.Header().Set("Content-Type", "image/svg+xml")
			w.Write(logo)
			return
		}
		if r.Method != "POST" || r.Header.Get("Origin") != "http://"+host || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Aria-Token")), []byte(token)) != 1 {
			deny()
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/api/close" {
			w.Write([]byte("{}"))
			select {
			case quit <- struct{}{}:
			default:
			}
			return
		}
		mu.Lock()
		defer mu.Unlock()
		s := state{Home: home, Manager: manager()}
		fail := func(e error) { s.Error = e.Error(); json.NewEncoder(w).Encode(s) }
		if parseErr != nil {
			fail(parseErr)
			return
		}
		if !filepath.IsAbs(home) {
			fail(fmt.Errorf("invalid CODEX_HOME"))
			return
		}
		inventory := func() {
			active, e := installed(home)
			if e != nil || !active.Enabled || active.Version == "" {
				return
			}
			current, e := readBundle(cache(home, active.Version))
			if e != nil || current.Version != active.Version {
				return
			}
			s.Current = active.Version
			s.ExpectedSkills = skillCount(current)
			info, e := probeHooks(home)
			if e == nil {
				s.Inventory = &info
			}
		}
		switch r.URL.Path {
		case "/api/check":
			offer = Release{}
			backup = bundle{}
			ready = false
			s.Checks, s.Ready = preflight()
			if s.Ready {
				var err error
				before, err = installed(home)
				if err != nil {
					fail(err)
					return
				}
				s.Current = before.Version
				s.Active = before.Enabled
				if before.Version != "" {
					backup, _ = previous(home)
					s.Previous = backup.Version
					if backup.Version != "" {
						s.BackupID = key(backup)
					}
					s.Embedded = before.Version == p.Version && compareDir(cache(home, p.Version), p.Files) == nil
				}
				scanID = rand.Text()
				s.ScanID = scanID
				ready = true
			}
		case "/api/latest":
			if !ready {
				deny()
				return
			}
			v := before.Version
			if v == "" {
				v = p.Version
			}
			var err error
			offer, err = latest(v, needsStable(home, before.Version, p))
			if err != nil {
				fail(err)
				return
			}
			s.Available = offer.Version
			if offer.Version != "" {
				s.OfferID = offer.Version + "-" + offer.Digest
			}
		case "/api/install", "/api/update", "/api/rollback":
			if !ready {
				deny()
				return
			}
			if r.Header.Get("X-Aria-Scan") != scanID {
				fail(fmt.Errorf("setup changed, check again"))
				return
			}
			current, e := installed(home)
			if e != nil {
				fail(e)
				return
			}
			if current != before {
				fail(fmt.Errorf("profile changed"))
				return
			}
			target := p
			rollbackID := ""
			switch r.URL.Path {
			case "/api/rollback":
				if backup.Version == "" || r.Header.Get("X-Aria-Backup") != key(backup) {
					fail(fmt.Errorf("backup changed, check again"))
					return
				}
				rollbackID = key(backup)
				target, e = previous(home)
				if e != nil || target.Version == "" || key(target) != key(backup) {
					deny()
					return
				}
			case "/api/update":
				if offer.Version == "" {
					deny()
					return
				}
				if r.Header.Get("X-Aria-Offer") != offer.Version+"-"+offer.Digest {
					fail(fmt.Errorf("release offer changed, check for updates again"))
					return
				}
				target, e = offer.fetch()
				if e != nil {
					fail(e)
					return
				}
			default:
				if before.Version != "" && cmp(before.Version, p.Version) > 0 {
					deny()
					return
				}
			}
			ready = false
			if e = apply(home, target, before, rollbackID); e != nil {
				fail(e)
				return
			}
			if e = saveManager(); e != nil {
				s.Warning = e.Error()
			}
			s.Current = target.Version
			s.Done = true
			inventory()
		case "/api/verify":
			inventory()
		default:
			deny()
			return
		}
		json.NewEncoder(w).Encode(s)
	})
}
func main() {
	if runtime.GOOS == "darwin" {
		h, _ := os.UserHomeDir()
		paths := []string{"/opt/homebrew/bin", "/usr/local/bin", h + "/.local/bin", h + "/.volta/bin"}
		nvm, _ := filepath.Glob(h + "/.nvm/versions/node/*/bin")
		for i := len(nvm) - 1; i >= 0; i-- {
			paths = append(paths, nvm[i])
		}
		paths = append(paths, os.Getenv("PATH"), "/Applications/Codex.app/Contents/Resources", h+"/Applications/Codex.app/Contents/Resources")
		os.Setenv("PATH", strings.Join(paths, ":"))
	}
	listener, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		panic(e)
	}
	host, token := listener.Addr().String(), rand.Text()
	srv := http.Server{Handler: newWizard(host, token), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
	go srv.Serve(listener)
	url := "http://" + host + "/#" + token
	if len(os.Args) == 2 && os.Args[1] == "--local-url" {
		fmt.Println(url)
	} else {
		bin := "/usr/bin/open"
		args := []string{url}
		if runtime.GOOS == "windows" {
			bin = filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe")
			args = []string{"url.dll,FileProtocolHandler", url}
		}
		if e = exec.Command(bin, args...).Start(); e != nil {
			panic(e)
		}
	}
	select {
	case <-quit:
	case <-time.After(45 * time.Minute):
	}
	srv.Shutdown(context.Background())
}
