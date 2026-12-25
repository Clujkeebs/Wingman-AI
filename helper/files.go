package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const most = 40 << 20 // what Wingman keeps of one file

// File is what is said about one: where it is, how large, when it changed.
type File struct {
	Path    string `json:"path"`
	Name    string `json:"name"`
	Size    int64  `json:"size"`
	Changed int64  `json:"changed"`
	Folder  bool   `json:"folder,omitempty"`
}

var errAway = errors.New("that place stays private: keys, passwords and what programs keep for themselves are never touched")

// secret are names of files that open doors.
var secret = regexp.MustCompile(`(?i)^(id_(rsa|dsa|ecdsa|ed25519).*|.*\.(pem|key|p12|pfx|kdbx?|keychain(-db)?|ppk|jks|gpg|asc|ovpn|mobileprovision|rdp|agilekeychain|1pux)|authorized_keys|known_hosts|credentials?(\..*)?|secrets?(\..*)?|.*(wallet|seed ?phrase|recovery ?(key|phrase|codes?)|passwords?|passwort).*|login data|cookies.*|logins\.json|key\d\.db)$`)

// programs start something when they are opened.
var programs = regexp.MustCompile(`(?i)\.(app|command|tool|sh|bash|zsh|fish|csh|py|pyw|rb|pl|js|jse|mjs|vbs?|vbe|wsf|wsh|ps1|psm1|bat|cmd|com|exe|msi|msix|appx|msp|scr|pif|cpl|hta|lnk|url|reg|inf|jar|jnlp|gadget|pkg|mpkg|dmg|iso|img|vhdx?|workflow|scpt|scptd|applescript|action|terminal|desktop|run|appimage|deb|rpm|webloc|inetloc|fileloc|settingcontent-ms|library-ms|search-ms|chm|xll|docm|xlsm|pptm|configprofile|mobileconfig|prefpane|saver|kext|plugin|osax|qlgenerator|mdimporter|service)$`)

func runs(p string) bool {
	if programs.MatchString(p) {
		return true
	}
	i, err := os.Stat(p)
	return err != nil || runtime.GOOS != "windows" && i.Mode().IsRegular() && i.Mode()&0o111 != 0 && filepath.Ext(p) == ""
}

func real(p string) (string, error) { return filepath.EvalSymlinks(p) }
func short(p string) string {
	h, err := real(home())
	if err != nil {
		h = home()
	}
	for _, r := range []string{h, home()} {
		if p == r {
			return "~"
		}
		if strings.HasPrefix(p, r+string(os.PathSeparator)) {
			return "~" + p[len(r):]
		}
	}
	return p
}

// drive is where a Mac keeps iCloud Drive. It lies among what programs keep, but it is theirs.
func drive(h string) string {
	return filepath.Join(h, "Library", "Mobile Documents", "com~apple~CloudDocs")
}

// open to Wingman: what lies in their own home, by its real place, and neither hidden nor what programs or keys live in.
func allowed(p string) bool {
	h, err := real(home())
	if err != nil {
		return false
	}
	r, err := filepath.Rel(h, p)
	if err != nil || r == ".." || strings.HasPrefix(r, ".."+string(os.PathSeparator)) || filepath.IsAbs(r) {
		return false
	}
	if d, err := filepath.Rel(drive(h), p); err == nil && d != ".." && !strings.HasPrefix(d, ".."+string(os.PathSeparator)) {
		r = d
	}
	for i, part := range strings.Split(r, string(os.PathSeparator)) {
		if part == "." {
			continue
		}
		if strings.HasPrefix(part, ".") || secret.MatchString(part) || strings.Contains(part, ":") {
			return false
		}
		if l := strings.ToLower(part); i == 0 && (l == "library" || l == "appdata" || l == "application data" || l == "local settings" || l == "ntuser.dat" || strings.HasPrefix(l, "ntuser")) {
			return false
		}
	}
	return true
}

// mine turns what was said into the real place, or refuses.
func mine(p string) (string, error) {
	if p == "" || len(p) > 2000 || strings.ContainsRune(p, 0) || strings.HasPrefix(p, `\\`) || strings.HasPrefix(p, "//") {
		return "", errArgs
	}
	if p == "~" || strings.HasPrefix(p, "~/") || strings.HasPrefix(p, `~\`) {
		p = filepath.Join(home(), filepath.FromSlash(strings.ReplaceAll(p[1:], `\`, "/")))
		if runtime.GOOS != "windows" {
			p = filepath.Clean(p)
		}
	}
	if !filepath.IsAbs(p) {
		p = filepath.Join(home(), p)
	}
	r, err := real(p)
	if err != nil {
		return "", errors.New("there is no such file on this computer")
	}
	if !allowed(r) {
		return "", errAway
	}
	return r, nil
}

var kinds = map[string]*regexp.Regexp{
	"pdf":          regexp.MustCompile(`(?i)\.pdf$`),
	"picture":      regexp.MustCompile(`(?i)\.(jpe?g|png|heic|heif|gif|webp|tiff?|raw|dng|cr[23]|nef|arw|svg|psd)$`),
	"video":        regexp.MustCompile(`(?i)\.(mp4|mov|m4v|avi|mkv|webm)$`),
	"sound":        regexp.MustCompile(`(?i)\.(mp3|m4a|wav|aac|flac|aiff?|ogg)$`),
	"spreadsheet":  regexp.MustCompile(`(?i)\.(xlsx?|numbers|csv|tsv|ods)$`),
	"presentation": regexp.MustCompile(`(?i)\.(pptx?|key|odp)$`),
	"document":     regexp.MustCompile(`(?i)\.(docx?|pages|txt|md|rtf|odt|pdf)$`),
	"folder":       nil,
}
var skip = map[string]bool{"node_modules": true, "vendor": true, "venv": true, "__pycache__": true, "Pods": true, "DerivedData": true, "target": true, "build": true, "dist": true}

func flat(s string) string {
	return strings.Join(strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) }), " ")
}

// find looks through their own folders for a few seconds. What fits the words best comes first, and of those the newest.
func find(ctx context.Context, said, kind string, days int) (any, error) {
	re, known := kinds[kind]
	if kind != "" && !known {
		return nil, errArgs
	}
	want := strings.Fields(flat(said))
	if len(want) == 0 && kind == "" && days == 0 || len(said) > 200 {
		return nil, errArgs
	}
	h, err := real(home())
	if err != nil {
		return nil, err
	}
	type hit struct {
		f     File
		score int
	}
	var hits []hit
	over, seen, all := time.Now().Add(6*time.Second), 0, true
	look := func(root string) {
		_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
			if seen++; seen&255 == 0 && (time.Now().After(over) || ctx.Err() != nil) || seen > 600_000 {
				all = false
				return filepath.SkipAll
			}
			if err != nil {
				if d != nil && d.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if p == root {
				return nil
			}
			if !allowed(p) || d.IsDir() && skip[d.Name()] {
				if d.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			pack := d.IsDir() && filepath.Ext(d.Name()) != "" && kind != "folder" && (strings.HasSuffix(d.Name(), ".app") || strings.HasSuffix(d.Name(), ".pages") || strings.HasSuffix(d.Name(), ".numbers") || strings.HasSuffix(d.Name(), ".photoslibrary") || strings.HasSuffix(d.Name(), ".key"))
			after := func() error {
				if pack {
					return filepath.SkipDir
				}
				return nil
			}
			if d.IsDir() && !pack && kind != "" && kind != "folder" || kind == "folder" && !d.IsDir() || re != nil && !re.MatchString(d.Name()) {
				return after()
			}
			if d.IsDir() && kind == "" && len(want) == 0 {
				return nil
			}
			n, place, s := " "+flat(d.Name())+" ", " "+flat(short(p))+" ", 0
			for _, w := range want {
				switch {
				case strings.Contains(n, " "+w+" "):
					s += 3
				case strings.Contains(n, w):
					s += 2
				case strings.Contains(place, w):
					s++
				default:
					return after()
				}
			}
			if len(want) > 0 && s < len(want)+1 && !strings.Contains(n, want[0]) { // only the folder around it fits
				s = 0
			}
			i, err := d.Info()
			if err != nil || days > 0 && time.Since(i.ModTime()) > time.Duration(days)*24*time.Hour {
				return after()
			}
			if strings.TrimSpace(n) == strings.Join(want, " ") {
				s += 2
			}
			hits = append(hits, hit{File{short(p), d.Name(), i.Size(), i.ModTime().UnixMilli(), d.IsDir() && !pack}, s})
			return after()
		})
	}
	// What people save lies here most of the time, so it is looked at before the time is up.
	firsts := []string{"Desktop", "Downloads", "Documents"}
	for _, f := range firsts {
		if p, err := real(filepath.Join(h, f)); err == nil && allowed(p) {
			look(p)
		}
	}
	if rest, err := os.ReadDir(h); err == nil {
		for _, d := range rest {
			p := filepath.Join(h, d.Name())
			if d.IsDir() && allowed(p) && d.Name() != "Desktop" && d.Name() != "Downloads" && d.Name() != "Documents" {
				look(p)
			}
		}
	}
	if _, err := os.Stat(drive(h)); err == nil {
		look(drive(h))
	}
	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].score != hits[j].score {
			return hits[i].score > hits[j].score
		}
		return hits[i].f.Changed > hits[j].f.Changed
	})
	out := []File{}
	for _, x := range hits[:min(len(hits), 20)] {
		out = append(out, x.f)
	}
	return map[string]any{"files": out, "found": len(hits), "all": all}, nil
}

// list says what is in a folder, the newest first.
func list(folder string) (any, error) {
	if folder == "" {
		folder = "~"
	}
	p, err := mine(folder)
	if err != nil {
		return nil, err
	}
	l, err := os.ReadDir(p)
	if err != nil {
		return nil, errors.New("that folder can't be opened. On a Mac, allow it in System Settings, Privacy & Security, Files and Folders")
	}
	out := []File{}
	for _, d := range l {
		at := filepath.Join(p, d.Name())
		if !allowed(at) {
			continue
		}
		if i, err := d.Info(); err == nil {
			out = append(out, File{short(at), d.Name(), i.Size(), i.ModTime().UnixMilli(), d.IsDir()})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Changed > out[j].Changed })
	n := len(out)
	return map[string]any{"folder": short(p), "files": out[:min(n, 60)], "found": n, "all": n <= 60}, nil
}

func read(p string) (any, error) {
	i, err := os.Stat(p)
	if err != nil || !i.Mode().IsRegular() {
		return nil, errors.New("that is no file to read")
	}
	f, err := os.Open(p)
	if err != nil {
		return nil, errors.New("that file can't be opened")
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 200_000))
	if err != nil {
		return nil, errors.New("that file can't be read")
	}
	if bytes.IndexByte(b, 0) >= 0 || !utf8.Valid(b[:max(0, len(b)-4)]) {
		return nil, errors.New("that is no plain text. Send the file instead")
	}
	return map[string]any{"path": short(p), "text": strings.ToValidUTF8(string(b), ""), "more": i.Size() > 200_000}, nil
}

// ticketed: the brain names the place for one file by a word of its own. Another server or another page of it can't be named.
var ticketed = regexp.MustCompile(`^[A-Za-z0-9_-]{20,60}$`)

func upload(ctx context.Context, c Config, to, p string) (any, error) {
	i, err := os.Stat(p)
	if err != nil || !i.Mode().IsRegular() || !ticketed.MatchString(to) {
		return nil, errors.New("that is no single file")
	}
	if i.Size() > most {
		return nil, errors.New("that file is larger than 40 MB")
	}
	f, err := os.Open(p)
	if err != nil {
		return nil, errors.New("that file can't be opened")
	}
	defer f.Close()
	r, err := http.NewRequestWithContext(ctx, "POST", c.Server+"/v1/computer/"+to, f)
	if err != nil {
		return nil, err
	}
	r.ContentLength = i.Size()
	r.Header.Set("Authorization", "Door "+c.Key)
	r.Header.Set("Content-Type", "application/octet-stream")
	r.Header.Set("X-Name", url.PathEscape(filepath.Base(p)))
	a, err := http.DefaultClient.Do(r)
	if err != nil {
		return nil, errors.New("the file didn't get through")
	}
	defer a.Body.Close()
	var got struct{ Error string }
	_ = json.NewDecoder(io.LimitReader(a.Body, 1<<16)).Decode(&got)
	if a.StatusCode != 200 {
		return nil, errors.New(strings.TrimSpace("the file didn't get through. " + got.Error))
	}
	return map[string]any{"path": short(p), "name": filepath.Base(p), "size": i.Size()}, nil
}

var notInNames = regexp.MustCompile(`[\x00-\x1f<>:"/\\|?*]+`)

// download puts something from Wingman into Downloads, under a name that isn't there yet.
func download(ctx context.Context, c Config, to, name string) (string, error) {
	if !ticketed.MatchString(to) {
		return "", errArgs
	}
	name = strings.Trim(notInNames.ReplaceAllString(filepath.Base(name), " "), " .")
	if name == "" {
		name = "From Wingman"
	}
	if r := []rune(name); len(r) > 120 {
		name = string(r[len(r)-120:])
	}
	r, err := http.NewRequestWithContext(ctx, "GET", c.Server+"/v1/computer/"+to, nil)
	if err != nil {
		return "", err
	}
	r.Header.Set("Authorization", "Door "+c.Key)
	a, err := http.DefaultClient.Do(r)
	if err != nil || a.StatusCode != 200 {
		if a != nil {
			a.Body.Close()
		}
		return "", errors.New("the file didn't get through")
	}
	defer a.Body.Close()
	dir := filepath.Join(home(), "Downloads")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	ext, stem := filepath.Ext(name), strings.TrimSuffix(name, filepath.Ext(name))
	for i := 1; i < 200; i++ {
		at := filepath.Join(dir, name)
		if i > 1 {
			at = filepath.Join(dir, fmt.Sprintf("%s %d%s", stem, i, ext))
		}
		f, err := os.OpenFile(at, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if errors.Is(err, fs.ErrExist) {
			continue
		}
		if err != nil {
			return "", errors.New("nothing can be saved in Downloads")
		}
		n, err := io.Copy(f, io.LimitReader(a.Body, most+1))
		if e := f.Close(); err == nil {
			err = e
		}
		if err != nil || n > most {
			_ = os.Remove(at)
			return "", errors.New("the file didn't get through")
		}
		fromElsewhere(at) // the system asks before a program among them starts
		return at, nil
	}
	return "", errors.New("there are too many files of that name in Downloads")
}
