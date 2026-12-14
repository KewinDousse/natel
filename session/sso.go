package main

import (
	"bytes"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"net/netip"
	"net/textproto"
	"net/url"
	"slices"
	"strconv"
	"strings"
)

// Sign-in from an SSO proxy's header (ADR 071).

const (
	// proxySecretHeader carries NATEL_SSO_PROXY_SECRET, which the SSO proxy
	// adds to every request.
	proxySecretHeader = "Natel-Sso-Proxy-Secret"
	// peerHeader is the address of the connection Caddy received the
	// request on, which Caddy sets over anything the client sent.
	peerHeader        = "Natel-Peer"
	minProxySecret    = 32
	authModeLogin     = "natel_login"
	authModeSSO       = "sso"
	authModeMixed     = "mixed"
	ssoVariablePrefix = "NATEL_SSO_"
	// allowNoSecretVariable lets sso and mixed run without the proxy's
	// secret (ADR 074).
	allowNoSecretVariable = "NATEL_SSO_ALLOW_PROXY_WITHOUT_SECRET"
)

var (
	requiredSSOVariables = []string{"NATEL_SSO_HEADER", "NATEL_SSO_ACCOUNTS_FILE", "NATEL_SSO_PROXIES"}
	// ssoVariables are the NATEL_SSO_* variables Natel reads.
	ssoVariables = append(slices.Clone(requiredSSOVariables), "NATEL_SSO_PROXY_SECRET", allowNoSecretVariable, "NATEL_SSO_LOGOUT_URL")
)

type account struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// ssoConfig is how sso and mixed read the proxy's header. A nil one is
// natel_login: the form only.
type ssoConfig struct {
	// formToo is mixed: the form for users the accounts file doesn't map.
	formToo bool
	// header is the canonical name of the header naming the SSO user.
	header   string
	accounts map[string]account
	proxies  []netip.Prefix
	// secret is "" when the header is read on the proxy's address alone.
	secret string
	// logoutURL is the provider's sign-out page, "" for none.
	logoutURL string
}

// reservedHeaders are headers Natel, Caddy or the CardDAV server read for
// themselves: an SSO header of that name would carry a client's value.
var reservedHeaders = map[string]bool{
	"Accept": true, "Authorization": true, "Connection": true, "Cookie": true,
	"Depth": true, "Destination": true, "Forwarded": true, "Host": true,
	"If-Match": true, "If-None-Match": true, "Origin": true, "Overwrite": true,
	"Proxy-Authorization": true, "Referer": true, "Te": true, "Trailer": true,
	"Transfer-Encoding": true, "Upgrade": true, "User-Agent": true, "Via": true,
}

var reservedHeaderPrefixes = []string{"Content-", "Natel-", "Sec-", "X-Forwarded-"}

// loadSSO reads NATEL_AUTH_MODE and the NATEL_SSO_* variables. Its errors
// name a variable, never the value of the file, the header or the secret.
func loadSSO(getenv func(string) string, environ []string, readFile func(string) ([]byte, error), httpsOnlyCookie bool) (*ssoConfig, error) {
	switch mode := getenv("NATEL_AUTH_MODE"); mode {
	case "", authModeLogin:
		for _, entry := range environ {
			name, value, _ := strings.Cut(entry, "=")
			if strings.HasPrefix(name, ssoVariablePrefix) && value != "" {
				return nil, errors.New(name + " is set, but NATEL_AUTH_MODE is natel_login: set NATEL_AUTH_MODE to sso or mixed, or unset " + name)
			}
		}
		return nil, nil
	case authModeSSO, authModeMixed:
		config := &ssoConfig{formToo: mode == authModeMixed}
		// A mistyped name would leave its setting out without a word.
		for _, entry := range environ {
			name, value, _ := strings.Cut(entry, "=")
			if strings.HasPrefix(name, ssoVariablePrefix) && value != "" && !slices.Contains(ssoVariables, name) {
				return nil, errors.New(name + " is not a variable Natel reads")
			}
		}
		for _, name := range requiredSSOVariables {
			if getenv(name) == "" {
				return nil, errors.New("NATEL_AUTH_MODE " + mode + " needs " + name)
			}
		}
		// The cookie then has the __Host- name, which a sibling subdomain
		// can't plant in front of the header's session (ADR 046).
		if !httpsOnlyCookie {
			return nil, errors.New("NATEL_AUTH_MODE " + mode + " needs NATEL_HTTPS_ONLY_COOKIE=true")
		}
		var err error
		if config.header, err = ssoHeader(getenv("NATEL_SSO_HEADER")); err != nil {
			return nil, err
		}
		if config.proxies, err = ssoProxies(getenv("NATEL_SSO_PROXIES")); err != nil {
			return nil, err
		}
		config.secret = getenv("NATEL_SSO_PROXY_SECRET")
		withoutSecret := false
		if raw := getenv(allowNoSecretVariable); raw != "" {
			if withoutSecret, err = strconv.ParseBool(raw); err != nil {
				return nil, errors.New(allowNoSecretVariable + " must be true or false")
			}
		}
		switch {
		case config.secret == "" && !withoutSecret:
			return nil, errors.New("NATEL_SSO_PROXY_SECRET is not set: set it, or set " + allowNoSecretVariable + "=true to sign in on the proxy's address alone")
		case config.secret != "" && withoutSecret:
			return nil, errors.New("NATEL_SSO_PROXY_SECRET is set, but " + allowNoSecretVariable + " is true: unset one of them")
		case config.secret != "" && len(config.secret) < minProxySecret:
			return nil, errors.New("NATEL_SSO_PROXY_SECRET is shorter than 32 characters")
		}
		if config.accounts, err = ssoAccounts(getenv("NATEL_SSO_ACCOUNTS_FILE"), readFile); err != nil {
			return nil, err
		}
		if raw := getenv("NATEL_SSO_LOGOUT_URL"); raw != "" {
			u, err := url.Parse(raw)
			if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
				return nil, errors.New("NATEL_SSO_LOGOUT_URL is not an http or https URL")
			}
			config.logoutURL = raw
		}
		return config, nil
	default:
		return nil, errors.New("NATEL_AUTH_MODE must be natel_login, sso or mixed")
	}
}

func ssoHeader(raw string) (string, error) {
	if !validHeaderName(raw) {
		return "", errors.New("NATEL_SSO_HEADER is not a header name")
	}
	name := textproto.CanonicalMIMEHeaderKey(raw)
	if reservedHeaders[name] || slices.ContainsFunc(reservedHeaderPrefixes, func(prefix string) bool { return strings.HasPrefix(name, prefix) }) {
		return "", errors.New("NATEL_SSO_HEADER names a header Natel or the CardDAV server reads")
	}
	return name, nil
}

// validHeaderName keeps to letters, digits, "-" and "_": the Caddyfile
// reads the name too, where the rest of RFC 9110's token characters would
// be quotes or placeholders.
func validHeaderName(name string) bool {
	if name == "" {
		return false
	}
	for _, c := range []byte(name) {
		if !('a' <= c && c <= 'z' || 'A' <= c && c <= 'Z' || '0' <= c && c <= '9' || c == '-' || c == '_') {
			return false
		}
	}
	return true
}

// ssoProxies reads addresses and ranges split by spaces or commas. A
// catch-all range would let any client name its SSO user.
func ssoProxies(raw string) ([]netip.Prefix, error) {
	var proxies []netip.Prefix
	for _, field := range strings.FieldsFunc(raw, func(r rune) bool { return r == ',' || r == ' ' || r == '\t' || r == '\n' }) {
		if field == "private_ranges" {
			return nil, errors.New("NATEL_SSO_PROXIES can't hold private_ranges: list the proxies' own addresses")
		}
		prefix, err := netip.ParsePrefix(field)
		if err != nil {
			addr, addrErr := netip.ParseAddr(field)
			if addrErr != nil {
				return nil, errors.New("NATEL_SSO_PROXIES holds something other than an address or a range: " + field)
			}
			// A zoned address never matches a peer's.
			if addr.Zone() != "" {
				return nil, errors.New("NATEL_SSO_PROXIES can't hold an address with a zone: " + field)
			}
			prefix = netip.PrefixFrom(addr, addr.BitLen())
		}
		if prefix.Addr().Is4In6() {
			// Shorter than /96, the range reaches past the IPv4-mapped block.
			if prefix.Bits() < 96 {
				return nil, errors.New("NATEL_SSO_PROXIES holds an IPv4-mapped range wider than IPv4: " + field)
			}
			prefix = netip.PrefixFrom(prefix.Addr().Unmap(), prefix.Bits()-96)
		}
		if prefix.Bits() == 0 {
			return nil, errors.New("NATEL_SSO_PROXIES can't hold " + field + ", which takes in every address")
		}
		proxies = append(proxies, prefix.Masked())
	}
	if len(proxies) == 0 {
		return nil, errors.New("NATEL_AUTH_MODE sso or mixed needs NATEL_SSO_PROXIES")
	}
	return proxies, nil
}

// ssoAccounts reads the file as a JSON object mapping each SSO user name to
// a CardDAV username and password.
func ssoAccounts(path string, readFile func(string) ([]byte, error)) (map[string]account, error) {
	raw, err := readFile(path)
	if err != nil {
		return nil, errors.New("NATEL_SSO_ACCOUNTS_FILE can't be read")
	}
	invalid := errors.New("NATEL_SSO_ACCOUNTS_FILE is not a JSON object mapping each SSO user name to a username and a password")
	// Read key by key: a map would keep the last of two entries for one
	// user without a word.
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if open, err := decoder.Token(); err != nil || open != json.Delim('{') {
		return nil, invalid
	}
	accounts := map[string]account{}
	for decoder.More() {
		key, err := decoder.Token()
		user, _ := key.(string)
		var acc account
		if err != nil || user == "" || decoder.Decode(&acc) != nil || !validCredentials(acc.Username, acc.Password) {
			return nil, invalid
		}
		if _, twice := accounts[user]; twice {
			return nil, errors.New("NATEL_SSO_ACCOUNTS_FILE maps an SSO user name twice")
		}
		accounts[user] = acc
	}
	if closing, err := decoder.Token(); err != nil || closing != json.Delim('}') || decoder.More() || len(accounts) == 0 {
		return nil, invalid
	}
	return accounts, nil
}

// refuseAmbiguous answers 400 to a request carrying the SSO header or the
// proxy's secret twice, whether it would be read or not: two values leave
// it to each reader which one counts.
func (s *server) refuseAmbiguous(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.sso != nil && (len(r.Header.Values(s.sso.header)) > 1 || len(r.Header.Values(proxySecretHeader)) > 1) {
			s.log.Warn("request refused: it carries the SSO header or the proxy's secret twice")
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ssoUser is the request's SSO user name, "" for none: the header is read
// only on a request Caddy forwarded from a connection of a listed proxy,
// carrying the proxy's secret when there is one.
func (s *server) ssoUser(r *http.Request) string {
	if s.sso == nil || !s.fromCaddy(r) || !s.sso.fromProxy(r) {
		return ""
	}
	if s.sso.secret != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get(proxySecretHeader)), []byte(s.sso.secret)) != 1 {
		return ""
	}
	return r.Header.Get(s.sso.header)
}

// formAllowed tells whether the form may sign in: in sso never, and in
// mixed only a user the accounts file doesn't map.
func (s *server) formAllowed(ssoUser string) bool {
	_, mapped := s.mapped(ssoUser)
	return s.sso == nil || (s.sso.formToo && !mapped)
}

// mapped is the CardDAV account the accounts file maps the SSO user to.
func (s *server) mapped(ssoUser string) (account, bool) {
	if s.sso == nil || ssoUser == "" {
		return account{}, false
	}
	acc, ok := s.sso.accounts[ssoUser]
	return acc, ok
}

// fromCaddy tells whether Caddy sent the request, which only Caddy's
// secret proves on the loopback.
func (s *server) fromCaddy(r *http.Request) bool {
	return subtle.ConstantTimeCompare([]byte(r.Header.Get(secretHeader)), []byte(s.secret)) == 1
}

func (c *ssoConfig) fromProxy(r *http.Request) bool {
	peers := r.Header.Values(peerHeader)
	if len(peers) != 1 {
		return false
	}
	addr, err := netip.ParseAddr(peers[0])
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	for _, proxy := range c.proxies {
		if proxy.Contains(addr) {
			return true
		}
	}
	return false
}
