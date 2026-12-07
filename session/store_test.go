package main

import (
	"crypto/sha256"
	"fmt"
	"strings"
	"testing"
	"time"
)

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func TestStoreExpiresIdleSessions(t *testing.T) {
	c := &clock{t: time.Unix(1_700_000_000, 0)}
	st := newStore(c.now)
	token, _, err := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	if err != nil {
		t.Fatal(err)
	}
	c.t = c.t.Add(idleTimeout - time.Second)
	if _, ok := st.get(token, cookieName, ""); !ok {
		t.Fatal("a session used within the idle timeout expired")
	}
	c.t = c.t.Add(idleTimeout - time.Second)
	if _, ok := st.get(token, cookieName, ""); !ok {
		t.Fatal("activity didn't extend the session")
	}
	c.t = c.t.Add(idleTimeout)
	if _, ok := st.get(token, cookieName, ""); ok {
		t.Fatal("an idle session stayed open")
	}
}

func TestStoreEndsSessionsAtTheirLifetime(t *testing.T) {
	c := &clock{t: time.Unix(1_700_000_000, 0)}
	st := newStore(c.now)
	token, _, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	for c.t.Before(time.Unix(1_700_000_000, 0).Add(maxLifetime - time.Hour)) {
		c.t = c.t.Add(time.Hour)
		if _, ok := st.get(token, cookieName, ""); !ok {
			t.Fatal("an active session ended before its lifetime")
		}
	}
	c.t = c.t.Add(time.Hour)
	if _, ok := st.get(token, cookieName, ""); ok {
		t.Fatal("an active session outlived its lifetime")
	}
}

func TestStoreClosesAndSweeps(t *testing.T) {
	c := &clock{t: time.Unix(1_700_000_000, 0)}
	st := newStore(c.now)
	closed, id, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	if !st.closeAs(closed, id) {
		t.Fatal("the session's own id didn't close it")
	}
	if _, ok := st.get(closed, cookieName, ""); ok {
		t.Fatal("a closed session stayed open")
	}
	_, _, _ = st.open(session{username: "bob", credential: basicCredential("Basic y"), cookie: cookieName})
	c.t = c.t.Add(idleTimeout)
	st.sweep()
	if len(st.sessions) != 0 {
		t.Fatalf("%d expired sessions kept", len(st.sessions))
	}
}

func TestStoreCapsSessions(t *testing.T) {
	c := &clock{t: time.Unix(1_700_000_000, 0)}
	st := newStore(c.now)
	fill(st, maxSessions)
	if _, _, err := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName}); err != errFull {
		t.Fatalf("got %v, want errFull", err)
	}
	// Expired sessions make room again.
	c.t = c.t.Add(idleTimeout)
	if _, _, err := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName}); err != nil {
		t.Fatal(err)
	}
}

func TestStoreTokensAreUniqueAndUnguessable(t *testing.T) {
	st := newStore(time.Now)
	a, _, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	b, _, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	if a == b || len(a) < 43 {
		t.Fatalf("weak tokens: %q, %q", a, b)
	}
	if _, ok := st.get(a+"x", cookieName, ""); ok {
		t.Fatal("a altered token opened a session")
	}
}

func TestStoreIDsAreUniqueAndOpenNothing(t *testing.T) {
	st := newStore(time.Now)
	tokenA, idA, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	_, idB, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	if idA == idB || idA == tokenA || len(idA) < 43 {
		t.Fatalf("weak ids: %q, %q", idA, idB)
	}
	if _, ok := st.get(idA, cookieName, ""); ok {
		t.Fatal("an id opened a session as a token")
	}
	if s, ok := st.getAs(tokenA, cookieName, idA, ""); !ok || s.id != idA {
		t.Fatal("the session's own id didn't reach it")
	}
}

func TestStoreRefusesAnotherIDWithoutSideEffect(t *testing.T) {
	c := &clock{t: time.Unix(1_700_000_000, 0)}
	st := newStore(c.now)
	token, id, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	_, other, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	c.t = c.t.Add(idleTimeout - time.Second)
	for _, wrong := range []string{"", other} {
		if _, ok := st.getAs(token, cookieName, wrong, ""); ok {
			t.Fatalf("id %q reached the session", wrong)
		}
		if st.closeAs(token, wrong) {
			t.Fatalf("id %q closed the session", wrong)
		}
	}
	// The refusals didn't count as activity: the session still ends on time.
	c.t = c.t.Add(time.Second)
	if _, ok := st.getAs(token, cookieName, id, ""); ok {
		t.Fatal("a refused request kept the session alive")
	}
	// An ended session closes whatever the id, as a sign-out without one.
	if !st.closeAs(token, other) {
		t.Fatal("an expired session refused to close")
	}
}

func TestStoreKeepsEachUsersRecentSessionsOnly(t *testing.T) {
	c := &clock{t: time.Unix(1_700_000_000, 0)}
	st := newStore(c.now)
	var tokens []string
	for range maxPerUser {
		c.t = c.t.Add(time.Second)
		token, _, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
		tokens = append(tokens, token)
	}
	// The first one is used again: the second becomes the oldest.
	c.t = c.t.Add(time.Second)
	st.get(tokens[0], cookieName, "")
	_, _, _ = st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: cookieName})
	if _, ok := st.get(tokens[1], cookieName, ""); ok {
		t.Fatal("the least recently used session stayed open")
	}
	if _, ok := st.get(tokens[0], cookieName, ""); !ok {
		t.Fatal("a recently used session closed")
	}
	if _, _, err := st.open(session{username: "bob", credential: basicCredential("Basic y"), cookie: cookieName}); err != nil || len(st.sessions) != maxPerUser+1 {
		t.Fatalf("another user's sign-in: %v, %d sessions", err, len(st.sessions))
	}
}

func TestStoreReadsATokenUnderItsOwnCookieNameOnly(t *testing.T) {
	st := newStore(time.Now)
	token, _, _ := st.open(session{username: "alice", credential: basicCredential("Basic x"), cookie: secureCookieName})
	if _, ok := st.get(token, cookieName, ""); ok {
		t.Fatal("a __Host- token opened a session as a plain cookie")
	}
	if _, ok := st.get(token, secureCookieName, ""); !ok {
		t.Fatal("the token didn't open its session")
	}
}

func TestStoreCountsSpellingsOfALoginAsOneAccount(t *testing.T) {
	st := newStore(time.Now)
	for i := range maxPerUser + 5 {
		_, _, _ = st.open(session{username: "alice" + strings.Repeat(" ", i%3), credential: basicCredential("Basic x"), cookie: cookieName})
		_, _, _ = st.open(session{username: "ALICE", credential: basicCredential("Basic x"), cookie: cookieName})
	}
	if len(st.sessions) != maxPerUser {
		t.Fatalf("%d sessions for one account", len(st.sessions))
	}
}

// fill opens n sessions for as many accounts, without open's per-account scan.
func fill(st *store, n int) {
	now := st.now()
	for i := range n {
		st.sessions[sha256.Sum256(fmt.Append(nil, i))] = &session{
			username: fmt.Sprint("user", i), credential: basicCredential("Basic x"), cookie: cookieName,
			created: now, lastSeen: now,
		}
	}
}
