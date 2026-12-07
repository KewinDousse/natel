package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	cookieName = "natel_session"
	// Over HTTPS: a sibling subdomain can't set a cookie with this prefix,
	// so it can't slip its own session in front of the user's.
	secureCookieName = "__Host-" + cookieName
	maxBodySize      = 4 << 10
	signInTimeout    = 30 * time.Second
	secretHeader     = "Natel-Session-Secret"
	// The app names the session it holds, so a request it sent for one user
	// never runs under the session another sign-in left in the cookie.
	sessionIDHeader = "Natel-Session-Id"
)

type server struct {
	httpsOnlyCookie bool
	updateChecker   *updateChecker
	store           *store
	verifier        *verifier
	log             *slog.Logger
	// secret is what Caddy sends /auth, so a local process that got hold of
	// a session cookie can't read the password from the loopback.
	secret string
	// sso is how the proxy's header signs users in, nil for the form only.
	sso *ssoConfig
}

// routes is what Caddy reaches on the loopback: /session through its
// reverse_proxy, /auth through forward_auth before every /dav request.
func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /session", s.signIn)
	mux.HandleFunc("GET /session", s.current)
	mux.HandleFunc("GET /updates", s.updates)
	mux.HandleFunc("POST /updates", s.updates)
	mux.HandleFunc("DELETE /session", s.signOut)
	mux.HandleFunc("GET /auth", s.authorize)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	return s.recoverPanics(noStore(s.refuseAmbiguous(mux)))
}

type credentials struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type signedIn struct {
	Username string `json:"username"`
	ID       string `json:"id"`
	// SSOUser is the SSO user name the session is tied to, if any.
	SSOUser string `json:"ssoUser,omitempty"`
	// Provider is set on a session the proxy's header opened.
	Provider *provider `json:"provider,omitempty"`
}

type provider struct {
	// LogoutURL is where signing out leads; without it, the app offers none.
	LogoutURL string `json:"logoutUrl,omitempty"`
}

// How the app can sign in, when it has no session.
const (
	signInForm = "form"
	// signInProvider: only through the SSO proxy, which didn't name a user.
	signInProvider = "provider"
	// signInUnmapped: the proxy named a user the accounts file doesn't map.
	signInUnmapped = "unmapped"
	// signInUnavailable: the header's session couldn't be opened.
	signInUnavailable = "unavailable"
)

type noSession struct {
	SignIn string `json:"signIn"`
}

func (s *server) answer(sess session) signedIn {
	signed := signedIn{Username: sess.username, ID: sess.id, SSOUser: sess.ssoUser}
	if sess.fromHeader && s.sso != nil {
		signed.Provider = &provider{LogoutURL: s.sso.logoutURL}
	}
	return signed
}

func (s *server) signIn(w http.ResponseWriter, r *http.Request) {
	ssoUser := s.ssoUser(r)
	if !s.formAllowed(ssoUser) {
		s.log.Info("sign-in refused: NATEL_AUTH_MODE keeps the form from this user")
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if !sameOrigin(r) {
		s.log.Warn("sign-in refused: the request doesn't come from Natel's own page")
		w.WriteHeader(http.StatusForbidden)
		return
	}
	// JSON only: a cross-site form can't send it without a CORS preflight.
	if media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); media != "application/json" {
		w.WriteHeader(http.StatusUnsupportedMediaType)
		return
	}
	var creds credentials
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&creds); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			return
		}
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if !validCredentials(creds.Username, creds.Password) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	cred, status := s.verify(r, creds.Username, creds.Password)
	if status == http.StatusUnauthorized {
		s.log.Info("sign-in rejected by the CardDAV server")
	}
	if status != 0 {
		w.WriteHeader(status)
		return
	}
	if status := s.open(w, r, session{username: creds.Username, credential: cred, ssoUser: ssoUser}); status != 0 {
		w.WriteHeader(status)
	}
}

// open stores the session and answers it with its cookie, or returns the
// status saying why it can't, for the caller to answer.
func (s *server) open(w http.ResponseWriter, r *http.Request, sess session) int {
	sess.cookie = cookieName
	if s.httpsOnlyCookie || secure(r) {
		sess.cookie = secureCookieName
	}
	token, id, err := s.store.open(sess)
	// Not a 503: the app would report the CardDAV server as unreachable.
	if errors.Is(err, errFull) {
		s.log.Warn("sign-in refused: session limit reached")
		return http.StatusTooManyRequests
	}
	if err != nil {
		s.log.Error("sign-in failed: no session token", "error", err.Error())
		return http.StatusInternalServerError
	}
	sess.id = id
	setCookie(w, sess.cookie, token, int(maxLifetime/time.Second))
	writeJSON(w, s.answer(sess))
	return 0
}

// current answers the browser's session. Without a live one, or once the
// request's SSO user ended it, the proxy's header opens one for a mapped
// user (ADR 071).
func (s *server) current(w http.ResponseWriter, r *http.Request) {
	if sess, ok := s.lookup(r); ok {
		writeJSON(w, s.answer(sess))
		return
	}
	ssoUser := s.ssoUser(r)
	acc, mapped := s.mapped(ssoUser)
	switch {
	case mapped:
		s.signInFromHeader(w, r, ssoUser, acc)
	case s.formAllowed(ssoUser):
		writeStatus(w, http.StatusUnauthorized, noSession{SignIn: signInForm})
	case ssoUser != "":
		s.log.Info("sign-in refused: the accounts file doesn't map the SSO user")
		writeStatus(w, http.StatusForbidden, noSession{SignIn: signInUnmapped})
	default:
		writeStatus(w, http.StatusUnauthorized, noSession{SignIn: signInProvider})
	}
}

// signInFromHeader opens a session with the account the SSO user is
// mapped to, under the form's checks but the body's (ADR 032).
func (s *server) signInFromHeader(w http.ResponseWriter, r *http.Request, ssoUser string, acc account) {
	unavailable := noSession{SignIn: signInUnavailable}
	if !sameOrigin(r) {
		s.log.Warn("sign-in refused: the request doesn't come from Natel's own page")
		writeStatus(w, http.StatusForbidden, unavailable)
		return
	}
	cred, status := s.verify(r, acc.Username, acc.Password)
	switch status {
	case 0:
	case http.StatusUnauthorized:
		s.log.Error("sign-in failed: the CardDAV server rejected the accounts file's credentials for an SSO user")
		writeStatus(w, http.StatusBadGateway, unavailable)
		return
	default:
		writeStatus(w, status, unavailable)
		return
	}
	if status := s.open(w, r, session{username: acc.Username, credential: cred, ssoUser: ssoUser, fromHeader: true}); status != 0 {
		writeStatus(w, status, unavailable)
	}
}

// verify checks the credentials against the CardDAV server. Short of a
// credential, it gives the status to answer, logged unless it is a
// rejection, which each sign-in reports its own way.
func (s *server) verify(r *http.Request, username, password string) (credential, int) {
	if s.verifier == nil {
		s.log.Error("sign-in impossible: CARDDAV_URL is not set")
		return nil, http.StatusServiceUnavailable
	}
	ctx, cancel := context.WithTimeout(r.Context(), signInTimeout)
	defer cancel()
	cred, err := s.verifier.verify(ctx, username, password, r.Header.Get("X-Forwarded-For"))
	switch {
	case errors.Is(err, errRejected):
		return nil, http.StatusUnauthorized
	case errors.Is(err, errUnreachable):
		s.log.Warn("sign-in failed: CardDAV server unreachable")
		return nil, http.StatusBadGateway
	case err != nil:
		s.log.Warn("sign-in failed: CardDAV server gave no DAV answer")
		return nil, http.StatusBadGateway
	}
	return cred, 0
}

// validCredentials refuses what Basic auth can't carry: an empty field, or
// a colon in the username.
func validCredentials(username, password string) bool {
	return username != "" && password != "" && !strings.Contains(username, ":")
}

func (s *server) signOut(w http.ResponseWriter, r *http.Request) {
	if !sameOrigin(r) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if token, _, ok := s.sessionToken(r); ok && !s.store.closeAs(token, sessionID(r)) {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	for _, name := range []string{secureCookieName, cookieName} {
		setCookie(w, name, "", -1)
	}
	w.WriteHeader(http.StatusNoContent)
}

// authorize answers forward_auth: a live session gets the Authorization
// header Caddy copies onto the request to the CardDAV server. Caddy names
// that request's method and URI, which a Digest credential signs.
func (s *server) authorize(w http.ResponseWriter, r *http.Request) {
	if !s.fromCaddy(r) {
		// Caddy's config lost the secret, as a caddy reload from outside
		// natel-session leaves it: every /dav request fails until a restart.
		s.log.Warn("credentials refused: the request doesn't carry Caddy's secret")
		w.WriteHeader(http.StatusForbidden)
		return
	}
	token, name, ok := s.sessionToken(r)
	if !ok {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	sess, ok := s.store.getAs(token, name, sessionID(r), s.ssoUser(r))
	if !ok {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Authorization", sess.credential.authorization(r.Header.Get("X-Forwarded-Method"), r.Header.Get("X-Forwarded-Uri")))
	w.WriteHeader(http.StatusNoContent)
}

// sessionID is the id the app names, or none when it gives several.
func sessionID(r *http.Request) string {
	if ids := r.Header.Values(sessionIDHeader); len(ids) == 1 {
		return ids[0]
	}
	return ""
}

// lookup is the cookie's live session, which a request of another SSO
// user ends.
func (s *server) lookup(r *http.Request) (session, bool) {
	token, name, ok := s.sessionToken(r)
	if !ok {
		return session{}, false
	}
	return s.store.get(token, name, s.ssoUser(r))
}

// sessionToken reads the session cookie, the __Host- one first. With
// httpsOnlyCookie it reads only that one, which no sibling subdomain can
// plant. Two cookies of the same name mean another one was slipped in:
// neither counts.
func (s *server) sessionToken(r *http.Request) (token, name string, ok bool) {
	names := []string{secureCookieName}
	if !s.httpsOnlyCookie {
		names = append(names, cookieName)
	}
	for _, name := range names {
		cookies := r.CookiesNamed(name)
		if len(cookies) == 1 {
			return cookies[0].Value, name, true
		}
		if len(cookies) > 1 {
			return "", "", false
		}
	}
	return "", "", false
}

// secure tells whether the browser reached Natel over HTTPS. Caddy's view
// comes first: a client chooses its Origin, and an http one would get it a
// plain cookie to slip into a browser. Behind a reverse proxy that
// terminates TLS, Caddy may only have seen HTTP: the page's Origin decides.
func secure(r *http.Request) bool {
	if r.Header.Get("X-Forwarded-Proto") == "https" {
		return true
	}
	origin, err := url.Parse(r.Header.Get("Origin"))
	return err == nil && origin.Scheme == "https"
}

// sameOrigin tells whether the request comes from Natel's own page. A
// browser says so in Sec-Fetch-Site, which no page can set, whatever Host
// a reverse proxy passes on. Without it, an older browser's Origin must
// name the host Natel is reached at.
func sameOrigin(r *http.Request) bool {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" {
		return site == "same-origin"
	}
	origin, err := url.Parse(r.Header.Get("Origin"))
	if err != nil || origin.Host == "" || (origin.Scheme != "http" && origin.Scheme != "https") {
		return false
	}
	host := r.Header.Get("X-Forwarded-Host")
	if host == "" {
		host = r.Host
	}
	return strings.EqualFold(origin.Host, host)
}

// setCookie scopes the session cookie to this host and keeps it from page
// scripts and from requests other sites start. Only the __Host- name is
// Secure: over plain HTTP, the browser would drop a Secure cookie.
func setCookie(w http.ResponseWriter, name, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   name == secureCookieName,
		SameSite: http.SameSiteStrictMode,
	})
}

func writeJSON(w http.ResponseWriter, v any) {
	writeStatus(w, http.StatusOK, v)
}

// writeStatus answers status with v as its JSON body.
func writeStatus(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func noStore(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

// recoverPanics answers a 500 instead of dropping the connection, and logs
// no request data.
func (s *server) recoverPanics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				if v == http.ErrAbortHandler {
					panic(v)
				}
				s.log.Error("request handler panicked", "path", r.URL.Path)
				w.WriteHeader(http.StatusInternalServerError)
			}
		}()
		next.ServeHTTP(w, r)
	})
}
