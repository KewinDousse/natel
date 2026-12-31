package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

const (
	ssoHeaderName = "X-Authentik-Username"
	proxySecret   = "proxy-secret-proxy-secret-proxy-secret"
	proxyAddr     = "172.20.0.5"
	accountsJSON  = `{"ada@corp": {"username": "alice", "password": "secret"}, "grace@corp": {"username": "alice", "password": "secret"}, "eve@corp": {"username": "alice", "password": "wrong"}}`
)

func ssoEnv(overrides map[string]string) (func(string) string, []string) {
	env := map[string]string{
		"NATEL_AUTH_MODE":         "sso",
		"NATEL_SSO_HEADER":        ssoHeaderName,
		"NATEL_SSO_ACCOUNTS_FILE": "/run/secrets/accounts.json",
		"NATEL_SSO_PROXIES":       "172.20.0.5, 10.0.0.0/8",
		"NATEL_SSO_PROXY_SECRET":  proxySecret,
	}
	for k, v := range overrides {
		env[k] = v
	}
	var environ []string
	for k, v := range env {
		environ = append(environ, k+"="+v)
	}
	return func(name string) string { return env[name] }, environ
}

func readAccounts(content string) func(string) ([]byte, error) {
	return func(string) ([]byte, error) { return []byte(content), nil }
}

func TestLoadSSOReadsAValidConfig(t *testing.T) {
	getenv, environ := ssoEnv(map[string]string{"NATEL_SSO_HEADER": "x-authentik-username", "NATEL_SSO_LOGOUT_URL": "https://auth.example.com/logout"})
	config, err := loadSSO(getenv, environ, readAccounts(accountsJSON), true)
	if err != nil {
		t.Fatal(err)
	}
	if config.formToo || config.header != ssoHeaderName || len(config.accounts) != 3 ||
		len(config.proxies) != 2 || config.logoutURL != "https://auth.example.com/logout" {
		t.Fatalf("config: %+v", config)
	}
	getenv, environ = ssoEnv(map[string]string{"NATEL_AUTH_MODE": "mixed"})
	if config, err := loadSSO(getenv, environ, readAccounts(accountsJSON), true); err != nil || !config.formToo {
		t.Fatalf("mixed: %+v, %v", config, err)
	}
}

func TestCardDAVModeRefusesSSOVariables(t *testing.T) {
	for _, mode := range []string{"", "carddav"} {
		getenv, environ := ssoEnv(map[string]string{"NATEL_AUTH_MODE": mode})
		if _, err := loadSSO(getenv, environ, readAccounts(accountsJSON), true); err == nil {
			t.Fatalf("mode %q started with NATEL_SSO_* set", mode)
		}
		env := map[string]string{"NATEL_AUTH_MODE": mode, "NATEL_SSO_LOGOUT_URL": ""}
		if config, err := loadSSO(func(n string) string { return env[n] }, []string{"NATEL_AUTH_MODE=" + mode, "NATEL_SSO_LOGOUT_URL="}, nil, false); err != nil || config != nil {
			t.Fatalf("mode %q without SSO variables: %+v, %v", mode, config, err)
		}
	}
}

// Without NATEL_SSO_* variables, so only the mode itself can be refused.
func TestUnknownModesAreRefused(t *testing.T) {
	for _, mode := range []string{"natel_login", "password", "CARDDAV"} {
		env := map[string]string{"NATEL_AUTH_MODE": mode}
		if _, err := loadSSO(func(n string) string { return env[n] }, []string{"NATEL_AUTH_MODE=" + mode}, nil, false); err == nil {
			t.Fatalf("mode %q started", mode)
		}
	}
}

func TestLoadSSORefusesUnsafeConfigs(t *testing.T) {
	for name, overrides := range map[string]map[string]string{
		"unknown mode":           {"NATEL_AUTH_MODE": "header"},
		"no header":              {"NATEL_SSO_HEADER": ""},
		"no accounts file":       {"NATEL_SSO_ACCOUNTS_FILE": ""},
		"no proxies":             {"NATEL_SSO_PROXIES": ""},
		"only separators":        {"NATEL_SSO_PROXIES": " , "},
		"no secret":              {"NATEL_SSO_PROXY_SECRET": ""},
		"no secret, not allowed": {"NATEL_SSO_PROXY_SECRET": "", allowNoSecretVariable: "false"},
		"secret and allowed":     {allowNoSecretVariable: "true"},
		"allowed not a bool":     {"NATEL_SSO_PROXY_SECRET": "", allowNoSecretVariable: "yes"},
		"short secret":           {"NATEL_SSO_PROXY_SECRET": strings.Repeat("s", 31)},
		"private_ranges":         {"NATEL_SSO_PROXIES": "172.20.0.5 private_ranges"},
		"every IPv4 address":     {"NATEL_SSO_PROXIES": "0.0.0.0/0"},
		"every IPv6 address":     {"NATEL_SSO_PROXIES": "::/0"},
		"every mapped IPv4":      {"NATEL_SSO_PROXIES": "::ffff:0.0.0.0/96"},
		"wider than mapped":      {"NATEL_SSO_PROXIES": "::ffff:0:0/80"},
		"zoned address":          {"NATEL_SSO_PROXIES": "fe80::1%eth0"},
		"not an address":         {"NATEL_SSO_PROXIES": "proxy.local"},
		"cookie header":          {"NATEL_SSO_HEADER": "cookie"},
		"authorization header":   {"NATEL_SSO_HEADER": "Authorization"},
		"natel header":           {"NATEL_SSO_HEADER": "Natel-Session-Id"},
		"forwarded header":       {"NATEL_SSO_HEADER": "X-Forwarded-User"},
		"not a header name":      {"NATEL_SSO_HEADER": "X User"},
		"Caddyfile quote":        {"NATEL_SSO_HEADER": "X-`User"},
		"relative logout URL":    {"NATEL_SSO_LOGOUT_URL": "/logout"},
		"javascript logout URL":  {"NATEL_SSO_LOGOUT_URL": "javascript:alert(1)"},
		"mistyped variable":      {"NATEL_SSO_LOGOUT": "https://sso.example/logout"},
	} {
		getenv, environ := ssoEnv(overrides)
		if _, err := loadSSO(getenv, environ, readAccounts(accountsJSON), true); err == nil {
			t.Errorf("%s: started", name)
		}
	}
	getenv, environ := ssoEnv(nil)
	if _, err := loadSSO(getenv, environ, readAccounts(accountsJSON), false); err == nil {
		t.Error("started without NATEL_HTTPS_ONLY_COOKIE=true")
	}
}

func TestLoadSSOWithoutTheSecretNeedsTheSetting(t *testing.T) {
	getenv, environ := ssoEnv(map[string]string{"NATEL_SSO_PROXY_SECRET": ""})
	_, err := loadSSO(getenv, environ, readAccounts(accountsJSON), true)
	if err == nil || !strings.Contains(err.Error(), allowNoSecretVariable+"=true") {
		t.Fatalf("no secret: %v", err)
	}
	getenv, environ = ssoEnv(map[string]string{"NATEL_SSO_PROXY_SECRET": "", allowNoSecretVariable: "true"})
	if config, err := loadSSO(getenv, environ, readAccounts(accountsJSON), true); err != nil || config.secret != "" {
		t.Fatalf("allowed: %+v, %v", config, err)
	}
	getenv, environ = ssoEnv(map[string]string{allowNoSecretVariable: "false"})
	if config, err := loadSSO(getenv, environ, readAccounts(accountsJSON), true); err != nil || config.secret != proxySecret {
		t.Fatalf("secret, setting false: %+v, %v", config, err)
	}
}

func TestLoadSSORefusesABadAccountsFileWithoutQuotingIt(t *testing.T) {
	getenv, environ := ssoEnv(nil)
	for name, content := range map[string]string{
		"not JSON":       `private-password`,
		"user twice":     `{"ada": {"username": "alice", "password": "private-password"}, "ada": {"username": "bob", "password": "private-password"}}`,
		"trailing value": `{"ada": {"username": "alice", "password": "private-password"}} {}`,
		"array":          `[]`,
		"empty":          `{}`,
		"no password":    `{"ada": {"username": "alice"}}`,
		"colon":          `{"ada": {"username": "al:ice", "password": "private-password"}}`,
		"unknown field":  `{"ada": {"username": "alice", "password": "private-password", "pasword": "x"}}`,
		"empty SSO name": `{"": {"username": "alice", "password": "private-password"}}`,
		"trailing data":  `{"ada": {"username": "alice", "password": "private-password"}} {}`,
	} {
		_, err := loadSSO(getenv, environ, readAccounts(content), true)
		if err == nil {
			t.Errorf("%s: started", name)
			continue
		}
		if strings.Contains(err.Error(), "private-password") || strings.Contains(err.Error(), "alice") {
			t.Errorf("%s: the error quotes the file: %v", name, err)
		}
	}
	unreadable := func(string) ([]byte, error) { return nil, errors.New("permission denied") }
	if _, err := loadSSO(getenv, environ, unreadable, true); err == nil {
		t.Error("started with an unreadable accounts file")
	}
}

func newSSOServer(t *testing.T, mode string, logs io.Writer) (http.Handler, *store) {
	t.Helper()
	return newSSOServerWith(t, map[string]string{"NATEL_AUTH_MODE": mode}, logs)
}

func newSSOServerWith(t *testing.T, overrides map[string]string, logs io.Writer) (http.Handler, *store) {
	t.Helper()
	overrides["NATEL_SSO_LOGOUT_URL"] = "https://auth.example.com/logout"
	getenv, environ := ssoEnv(overrides)
	config, err := loadSSO(getenv, environ, readAccounts(accountsJSON), true)
	if err != nil {
		t.Fatal(err)
	}
	upstream, _ := url.Parse(fakeDav(t).URL)
	st := newStore(time.Now)
	return (&server{store: st, verifier: newVerifier(upstream), log: newLogger(logs), secret: testSecret, httpsOnlyCookie: true, sso: config}).routes(), st
}

// viaProxy is a request as Caddy forwards it from the SSO proxy, naming
// user, or no one when user is "".
func viaProxy(r *http.Request, user string) *http.Request {
	r.Header.Set(secretHeader, testSecret)
	r.Header.Set(peerHeader, proxyAddr)
	r.Header.Set(proxySecretHeader, proxySecret)
	r.Header.Set("Sec-Fetch-Site", "same-origin")
	if user != "" {
		r.Header.Set(ssoHeaderName, user)
	}
	return r
}

func sessionRequest() *http.Request {
	return httptest.NewRequest("GET", "/session", nil)
}

func readAnswer(t *testing.T, w *httptest.ResponseRecorder) signedIn {
	t.Helper()
	var body signedIn
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("answer %d %q: %v", w.Code, w.Body, err)
	}
	return body
}

func signInState(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	var body noSession
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("answer %d %q: %v", w.Code, w.Body, err)
	}
	return body.SignIn
}

func TestTheHeaderOpensASessionForAMappedUser(t *testing.T) {
	h, _ := newSSOServer(t, "sso", io.Discard)
	w := serve(h, viaProxy(sessionRequest(), "ada@corp"))
	if w.Code != http.StatusOK {
		t.Fatalf("GET /session: %d %s", w.Code, w.Body)
	}
	got := readAnswer(t, w)
	if got.Username != "alice" || got.SSOUser != "ada@corp" || got.Provider == nil || got.Provider.LogoutURL != "https://auth.example.com/logout" {
		t.Fatalf("answer: %+v", got)
	}
	c := sessionCookie(t, w)
	if c.Name != secureCookieName {
		t.Fatalf("cookie: %+v", c)
	}
	auth := serve(h, viaProxy(as(authRequest(), c, got.ID), "ada@corp"))
	if auth.Code != http.StatusNoContent || auth.Header().Get("Authorization") != basic("alice", "secret") {
		t.Fatalf("auth: %d %q", auth.Code, auth.Header().Get("Authorization"))
	}
	// The same session answers the next read.
	again := serve(h, withCookie(viaProxy(sessionRequest(), "ada@corp"), c))
	if readAnswer(t, again).ID != got.ID || len(again.Result().Cookies()) != 0 {
		t.Fatalf("second read: %d %s", again.Code, again.Body)
	}
}

func TestTheHeaderIsReadOnlyFromTheProxyWithItsSecret(t *testing.T) {
	h, st := newSSOServer(t, "sso", io.Discard)
	for name, strip := range map[string]func(*http.Request){
		"no proxy secret":    func(r *http.Request) { r.Header.Del(proxySecretHeader) },
		"wrong proxy secret": func(r *http.Request) { r.Header.Set(proxySecretHeader, proxySecret+"x") },
		"another address":    func(r *http.Request) { r.Header.Set(peerHeader, "172.20.0.6") },
		"no address":         func(r *http.Request) { r.Header.Del(peerHeader) },
		"not from Caddy":     func(r *http.Request) { r.Header.Del(secretHeader) },
		"no header":          func(r *http.Request) { r.Header.Del(ssoHeaderName) },
		"empty header":       func(r *http.Request) { r.Header.Set(ssoHeaderName, "") },
	} {
		r := viaProxy(sessionRequest(), "ada@corp")
		strip(r)
		w := serve(h, r)
		if w.Code != http.StatusUnauthorized || signInState(t, w) != signInProvider {
			t.Errorf("%s: %d %s", name, w.Code, w.Body)
		}
	}
	// A range lists the proxy too.
	r := viaProxy(sessionRequest(), "ada@corp")
	r.Header.Set(peerHeader, "10.1.2.3")
	if w := serve(h, r); w.Code != http.StatusOK {
		t.Errorf("address in a listed range: %d", w.Code)
	}
	if len(st.sessions) != 1 {
		t.Fatalf("%d sessions opened", len(st.sessions))
	}
}

func TestWithoutTheSecretTheHeaderIsReadOnlyFromTheProxy(t *testing.T) {
	h, st := newSSOServerWith(t, map[string]string{"NATEL_SSO_PROXY_SECRET": "", allowNoSecretVariable: "true"}, io.Discard)
	for name, strip := range map[string]func(*http.Request){
		"another address": func(r *http.Request) { r.Header.Set(peerHeader, "172.20.0.6") },
		"no address":      func(r *http.Request) { r.Header.Del(peerHeader) },
		"not from Caddy":  func(r *http.Request) { r.Header.Del(secretHeader) },
		"no header":       func(r *http.Request) { r.Header.Del(ssoHeaderName) },
	} {
		r := viaProxy(sessionRequest(), "ada@corp")
		strip(r)
		w := serve(h, r)
		if w.Code != http.StatusUnauthorized || signInState(t, w) != signInProvider {
			t.Errorf("%s: %d %s", name, w.Code, w.Body)
		}
	}
	r := viaProxy(sessionRequest(), "ada@corp")
	r.Header.Del(proxySecretHeader)
	if w := serve(h, r); w.Code != http.StatusOK {
		t.Fatalf("from the proxy: %d %s", w.Code, w.Body)
	}
	if len(st.sessions) != 1 {
		t.Fatalf("%d sessions opened", len(st.sessions))
	}
}

func TestARequestCarryingTheHeaderOrTheSecretTwiceIsRefused(t *testing.T) {
	h, st := newSSOServer(t, "mixed", io.Discard)
	for name, r := range map[string]*http.Request{
		"header": func() *http.Request {
			r := viaProxy(sessionRequest(), "ada@corp")
			r.Header.Add(ssoHeaderName, "grace@corp")
			return r
		}(),
		"secret": func() *http.Request {
			r := viaProxy(sessionRequest(), "ada@corp")
			r.Header.Add(proxySecretHeader, proxySecret)
			return r
		}(),
		"header, not from the proxy": func() *http.Request {
			r := sessionRequest()
			r.Header.Add(ssoHeaderName, "ada@corp")
			r.Header.Add(ssoHeaderName, "grace@corp")
			return r
		}(),
		"auth": func() *http.Request {
			r := viaProxy(authRequest(), "ada@corp")
			r.Header.Add(ssoHeaderName, "ada@corp")
			return r
		}(),
	} {
		if w := serve(h, r); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
	if len(st.sessions) != 0 {
		t.Fatalf("%d sessions opened", len(st.sessions))
	}
}

func TestAnUnmappedUser(t *testing.T) {
	t.Run("sso", func(t *testing.T) {
		h, _ := newSSOServer(t, "sso", io.Discard)
		w := serve(h, viaProxy(sessionRequest(), "mallory@corp"))
		if w.Code != http.StatusForbidden || signInState(t, w) != signInUnmapped {
			t.Fatalf("GET /session: %d %s", w.Code, w.Body)
		}
		if w := serve(h, viaProxy(signInRequest(`{"username":"alice","password":"secret"}`), "mallory@corp")); w.Code != http.StatusForbidden {
			t.Fatalf("form sign-in: %d", w.Code)
		}
	})
	t.Run("mixed", func(t *testing.T) {
		h, _ := newSSOServer(t, "mixed", io.Discard)
		w := serve(h, viaProxy(sessionRequest(), "mallory@corp"))
		if w.Code != http.StatusUnauthorized || signInState(t, w) != signInForm {
			t.Fatalf("GET /session: %d %s", w.Code, w.Body)
		}
	})
}

func TestTheFormInEachMode(t *testing.T) {
	form := `{"username":"alice","password":"secret"}`
	t.Run("sso refuses it", func(t *testing.T) {
		h, _ := newSSOServer(t, "sso", io.Discard)
		if w := serve(h, signInRequest(form)); w.Code != http.StatusForbidden {
			t.Fatalf("form sign-in: %d", w.Code)
		}
		if w := serve(h, sessionRequest()); w.Code != http.StatusUnauthorized || signInState(t, w) != signInProvider {
			t.Fatalf("GET /session: %d %s", w.Code, w.Body)
		}
	})
	t.Run("mixed refuses it to a mapped user", func(t *testing.T) {
		h, _ := newSSOServer(t, "mixed", io.Discard)
		if w := serve(h, viaProxy(signInRequest(form), "ada@corp")); w.Code != http.StatusForbidden {
			t.Fatalf("form sign-in: %d", w.Code)
		}
	})
	t.Run("carddav says the form signs in", func(t *testing.T) {
		h := newTestServer(t, fakeDav(t).URL, io.Discard)
		if w := serve(h, viaProxy(sessionRequest(), "ada@corp")); w.Code != http.StatusUnauthorized || signInState(t, w) != signInForm {
			t.Fatalf("GET /session: %d %s", w.Code, w.Body)
		}
	})
}

// In mixed, a form session is tied to the SSO user its sign-in carried,
// or none: any other ends it, and the request never gets credentials.
func TestAFormSessionEndsOnAnotherSSOUser(t *testing.T) {
	form := `{"username":"alice","password":"secret"}`
	for name, tc := range map[string]struct{ signedInAs, then string }{
		"unmapped, then another": {"mallory@corp", "trent@corp"},
		"unmapped, then none":    {"mallory@corp", ""},
		"none, then unmapped":    {"", "mallory@corp"},
	} {
		t.Run(name, func(t *testing.T) {
			h, st := newSSOServer(t, "mixed", io.Discard)
			r := signInRequest(form)
			if tc.signedInAs != "" {
				r = viaProxy(r, tc.signedInAs)
			}
			signedIn := serve(h, r)
			if signedIn.Code != http.StatusOK || readAnswer(t, signedIn).SSOUser != tc.signedInAs {
				t.Fatalf("sign-in: %d %s", signedIn.Code, signedIn.Body)
			}
			c, id := sessionCookie(t, signedIn), sessionIDOf(t, signedIn)
			same := as(authRequest(), c, id)
			if tc.signedInAs != "" {
				same = viaProxy(same, tc.signedInAs)
			}
			if w := serve(h, same); w.Code != http.StatusNoContent {
				t.Fatalf("auth as the same SSO user: %d", w.Code)
			}
			other := viaProxy(as(authRequest(), c, id), tc.then)
			if w := serve(h, other); w.Code != http.StatusUnauthorized || w.Header().Get("Authorization") != "" {
				t.Fatalf("auth as another SSO user: %d %q", w.Code, w.Header().Get("Authorization"))
			}
			if len(st.sessions) != 0 {
				t.Fatal("the session outlived another SSO user's request")
			}
		})
	}
}

// A GET /session from another SSO user ends the session it finds and opens
// one for that user at once.
func TestAnotherSSOUserReplacesTheSession(t *testing.T) {
	h, st := newSSOServer(t, "sso", io.Discard)
	first := serve(h, viaProxy(sessionRequest(), "ada@corp"))
	c := sessionCookie(t, first)
	w := serve(h, withCookie(viaProxy(sessionRequest(), "grace@corp"), c))
	got := readAnswer(t, w)
	if w.Code != http.StatusOK || got.SSOUser != "grace@corp" || got.ID == readAnswer(t, first).ID {
		t.Fatalf("GET /session: %d %+v", w.Code, got)
	}
	if len(st.sessions) != 1 {
		t.Fatalf("%d sessions", len(st.sessions))
	}
}

// ADR 072: a request refused for its id ends no session, whatever SSO
// user it names.
func TestTheIDIsCheckedBeforeTheSSOUser(t *testing.T) {
	h, _ := newSSOServer(t, "sso", io.Discard)
	first := serve(h, viaProxy(sessionRequest(), "ada@corp"))
	c, id := sessionCookie(t, first), sessionIDOf(t, first)
	if w := serve(h, viaProxy(as(authRequest(), c, id+"x"), "grace@corp")); w.Code != http.StatusUnauthorized {
		t.Fatalf("auth with another id: %d", w.Code)
	}
	if w := serve(h, viaProxy(as(authRequest(), c, id), "ada@corp")); w.Code != http.StatusNoContent {
		t.Fatalf("the refused request ended the session: %d", w.Code)
	}
}

func TestAHeaderSignInRunsTheFormsChecks(t *testing.T) {
	h, st := newSSOServer(t, "sso", io.Discard)
	r := viaProxy(sessionRequest(), "ada@corp")
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	if w := serve(h, r); w.Code != http.StatusForbidden || signInState(t, w) != signInUnavailable {
		t.Fatalf("cross-site: %d %s", w.Code, w.Body)
	}
	if w := serve(h, viaProxy(sessionRequest(), "eve@corp")); w.Code != http.StatusBadGateway || signInState(t, w) != signInUnavailable {
		t.Fatalf("credentials the server rejects: %d %s", w.Code, w.Body)
	}
	fill(st, maxSessions)
	if w := serve(h, viaProxy(sessionRequest(), "ada@corp")); w.Code != http.StatusTooManyRequests || signInState(t, w) != signInUnavailable {
		t.Fatalf("session limit: %d %s", w.Code, w.Body)
	}
}

// SSO users sharing one CardDAV account each keep their own sessions.
func TestTheSessionCapCountsEachSSOUser(t *testing.T) {
	h, st := newSSOServer(t, "sso", io.Discard)
	for range maxPerUser {
		serve(h, viaProxy(sessionRequest(), "ada@corp"))
	}
	for range maxPerUser {
		serve(h, viaProxy(sessionRequest(), "grace@corp"))
	}
	if len(st.sessions) != 2*maxPerUser {
		t.Fatalf("%d sessions", len(st.sessions))
	}
	serve(h, viaProxy(sessionRequest(), "ada@corp"))
	if len(st.sessions) != 2*maxPerUser {
		t.Fatalf("%d sessions past one user's cap", len(st.sessions))
	}
}

func TestSSOLogsHoldNoPrivateData(t *testing.T) {
	var logs bytes.Buffer
	h, _ := newSSOServer(t, "sso", &logs)
	serve(h, viaProxy(sessionRequest(), "ada@corp"))
	serve(h, viaProxy(sessionRequest(), "eve@corp"))
	serve(h, viaProxy(sessionRequest(), "mallory@corp"))
	r := viaProxy(sessionRequest(), "ada@corp")
	r.Header.Add(ssoHeaderName, "ada@corp")
	serve(h, r)
	for _, private := range []string{"@corp", proxySecret, "wrong", "alice"} {
		if strings.Contains(logs.String(), private) {
			t.Errorf("logs hold %q: %s", private, logs.String())
		}
	}
	if logs.Len() == 0 {
		t.Fatal("nothing logged")
	}
}
