package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"syscall"
	"time"
)

const id = "aria@aria-dev"

var override string // set only by integration tests
func codex() string {
	if override != "" {
		return override
	}
	if runtime.GOOS == "windows" {
		if root := os.Getenv("APPDATA"); filepath.IsAbs(root) {
			files, _ := filepath.Glob(filepath.Join(root, "npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-*/vendor/*/bin/codex.exe"))
			if len(files) == 1 {
				return files[0]
			}
		}
	}
	if f, e := exec.LookPath("codex"); e == nil && (runtime.GOOS != "windows" || strings.EqualFold(filepath.Ext(f), ".exe")) {
		return f
	}
	return "codex" + map[bool]string{true: ".exe"}[runtime.GOOS == "windows"]
}
func command(ctx context.Context, home, bin string, args ...string) *exec.Cmd {
	c := exec.CommandContext(ctx, bin, args...)
	if home != "" {
		c.Dir = home
		c.Env = append(os.Environ(), "CODEX_HOME="+home)
	}
	c.SysProcAttr = &syscall.SysProcAttr{}
	if f := reflect.ValueOf(c.SysProcAttr).Elem().FieldByName("HideWindow"); f.IsValid() {
		f.SetBool(true)
	}
	c.WaitDelay = 2 * time.Second
	return c
}
func cli(home string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	b, err := command(ctx, home, codex(), append([]string{"plugin"}, args...)...).Output()
	if err != nil {
		details := err.Error()
		if exit, ok := err.(*exec.ExitError); ok {
			lines := strings.Split(strings.TrimSpace(string(exit.Stderr)), "\n")
			details += " " + lines[len(lines)-1]
		}
		return nil, fmt.Errorf("codex plugin %s: %s", args[0], details)
	}
	return b, nil
}

type plugin struct {
	Root, Version string
	Enabled       bool
}

func installed(home string) (plugin, error) {
	var p plugin
	if _, e := os.Stat(home); os.IsNotExist(e) {
		return p, nil
	}
	b, e := cli(home, "marketplace", "list", "--json")
	if e != nil {
		return p, e
	}
	var markets struct{ Marketplaces []struct{ Name, Root string } }
	if e = json.Unmarshal(b, &markets); e != nil {
		return p, e
	}
	for _, m := range markets.Marketplaces {
		if m.Name == "aria-dev" {
			p.Root = m.Root
		}
	}
	if p.Root == "" {
		return p, nil
	}
	b, e = cli(home, "list", "-m", "aria-dev", "--json")
	if e != nil {
		return p, e
	}
	var data struct {
		Installed []struct {
			PluginId, Version string
			Enabled           bool
		}
	}
	if e = json.Unmarshal(b, &data); e != nil {
		return p, e
	}
	for _, item := range data.Installed {
		if item.PluginId != id || !semver.MatchString(item.Version) {
			return p, fmt.Errorf("unexpected marketplace configuration")
		}
		p.Version = item.Version
		p.Enabled = item.Enabled
	}
	return p, nil
}
func cache(home, v string) string { return filepath.Join(home, "plugins/cache/aria-dev/aria", v) }

type Info struct{ Hooks, Skills, Trusted int }

func probeHooks(home string) (Info, error) {
	var info Info
	ctx, cancel := context.WithTimeout(context.Background(), 35*time.Second)
	defer cancel()
	c := command(ctx, home, codex(), "app-server")
	in, e := c.StdinPipe()
	if e != nil {
		return info, e
	}
	out, e := c.StdoutPipe()
	if e != nil {
		return info, e
	}
	if e = c.Start(); e != nil {
		return info, e
	}
	defer func() { in.Close(); cancel(); c.Wait() }()
	send := json.NewEncoder(in)
	if e = send.Encode(map[string]any{"method": "initialize", "id": 1, "params": map[string]any{"clientInfo": map[string]string{"name": "aria-setup", "title": "A.R.I.A.", "version": "3.2.0"}, "capabilities": map[string]bool{"experimentalApi": true}}}); e != nil {
		return info, e
	}
	lines := bufio.NewScanner(out)
	lines.Buffer(make([]byte, 65536), 8<<20)
	done := map[int]bool{}
	for lines.Scan() {
		var r struct {
			ID     int
			Error  any
			Result struct {
				Data []struct {
					Hooks []struct {
						PluginId, Source, EventName, TrustStatus string
						Enabled                                  bool
					}
					Skills []struct {
						Name    string
						Enabled bool
					}
				}
			}
		}
		if e = json.Unmarshal(lines.Bytes(), &r); e != nil {
			return info, e
		}
		if r.Error != nil {
			return info, fmt.Errorf("Codex API error")
		}
		if r.ID == 1 {
			send.Encode(map[string]string{"method": "initialized"})
			send.Encode(map[string]any{"method": "hooks/list", "id": 2, "params": map[string]any{"cwds": []string{home}}})
			send.Encode(map[string]any{"method": "skills/list", "id": 3, "params": map[string]any{"cwds": []string{home}, "forceReload": true}})
		}
		if (r.ID == 2 || r.ID == 3) && len(r.Result.Data) > 0 && !done[r.ID] {
			done[r.ID] = true
			d := r.Result.Data[0]
			for _, h := range d.Hooks {
				if h.PluginId == id && h.Enabled && h.Source == "plugin" {
					info.Hooks++
					if h.TrustStatus == "trusted" {
						info.Trusted++
					}
				}
			}
			for _, s := range d.Skills {
				if s.Enabled && strings.HasPrefix(s.Name, "aria:") {
					info.Skills++
				}
			}
			if len(done) == 2 {
				return info, nil
			}
		}
	}
	return info, fmt.Errorf("Codex API unavailable")
}
