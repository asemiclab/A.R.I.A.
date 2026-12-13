package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var semver = regexp.MustCompile("^(0|[1-9][0-9]{0,7})[.](0|[1-9][0-9]{0,7})[.](0|[1-9][0-9]{0,7})$")

func cmp(a, b string) int {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < 3; i++ {
		u, _ := strconv.Atoi(x[i])
		v, _ := strconv.Atoi(y[i])
		if u != v {
			return u - v
		}
	}
	return 0
}

type Release struct{ Version, URL, Digest string }

const repo = "asemiclab/A.R.I.A."

func selectRelease(raw []byte, current string, rc bool) (Release, error) {
	var r struct {
		Tag               string `json:"tag_name"`
		Draft, Prerelease bool
		Assets            []struct {
			Name, Digest string
			URL          string `json:"browser_download_url"`
		}
	}
	if err := json.Unmarshal(raw, &r); err != nil {
		return Release{}, err
	}
	v := strings.TrimPrefix(r.Tag, "v")
	if r.Draft || r.Prerelease {
		return Release{}, nil
	}
	if !semver.MatchString(v) || !semver.MatchString(current) || r.Tag != "v"+v {
		return Release{}, fmt.Errorf("unknown version")
	}
	if cmp(v, current) < 0 || v == current && !rc {
		return Release{}, nil
	}
	name := "aria-" + v + ".zip"
	for _, a := range r.Assets {
		if a.Name == name && a.URL == "https://github.com/"+repo+"/releases/download/v"+v+"/"+name && regexp.MustCompile("^sha256:[a-f0-9]{64}$").MatchString(a.Digest) {
			return Release{v, a.URL, a.Digest[7:]}, nil
		}
	}
	return Release{}, fmt.Errorf("no verified release asset")
}
func download(url string, max int64) ([]byte, error) {
	timeout := 20 * time.Second
	if max < limit {
		timeout = 5 * time.Second
	}
	c := &http.Client{Timeout: timeout, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) > 3 || r.URL.Scheme != "https" || r.URL.User != nil || (r.URL.Host != "release-assets.githubusercontent.com" && r.URL.Host != "objects.githubusercontent.com") {
			return fmt.Errorf("untrusted redirect")
		}
		return nil
	}}
	res, e := c.Get(url)
	if e != nil {
		return nil, fmt.Errorf("GitHub unavailable")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("GitHub HTTP %d", res.StatusCode)
	}
	b, e := io.ReadAll(io.LimitReader(res.Body, max+1))
	if int64(len(b)) > max {
		return nil, fmt.Errorf("size limit")
	}
	return b, e
}
func latest(current string, rc bool) (Release, error) {
	raw, e := download("https://api.github.com/repos/"+repo+"/releases/latest", 2<<20)
	if e != nil {
		return Release{}, e
	}
	return selectRelease(raw, current, rc)
}
func (r Release) fetch() (bundle, error) {
	b, e := download(r.URL, limit)
	if e != nil {
		return bundle{}, e
	}
	p, e := unpack(b, r.Digest)
	if e == nil && p.Version != r.Version {
		return bundle{}, fmt.Errorf("release version mismatch")
	}
	return p, e
}
