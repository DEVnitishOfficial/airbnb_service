package app

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// startServe runs serve on a free port and returns its address, a func that
// sends the stop signal, and the channel serve's result arrives on.
func startServe(t *testing.T, h http.Handler, timeout time.Duration, cleanups ...func(context.Context) error) (string, context.CancelFunc, <-chan error) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	done := make(chan error, 1)
	go func() {
		done <- serve(ctx, &http.Server{Handler: h, ReadHeaderTimeout: time.Second}, ln, timeout, cleanups...)
	}()
	return "http://" + ln.Addr().String(), cancel, done
}

// get requests url, a test server this file started.
func get(url string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	return testClient.Do(req)
}

// testClient gives up on its own, so a stuck request fails the test instead of
// hanging it.
var testClient = &http.Client{Timeout: 5 * time.Second}

// waitStarted waits for the handler to start, failing fast if the request
// failed first.
func waitStarted(t *testing.T, started <-chan struct{}, reqErr <-chan error) {
	t.Helper()
	select {
	case <-started:
	case err := <-reqErr:
		t.Fatalf("request failed before reaching the handler: %v", err)
	case <-time.After(5 * time.Second):
		t.Fatal("the request never reached the handler")
	}
}

func waitResult(t *testing.T, done <-chan error) error {
	t.Helper()
	select {
	case err := <-done:
		return err
	case <-time.After(5 * time.Second):
		t.Fatal("serve did not return")
		return nil
	}
}

func TestServeFinishesInFlightRequestsBeforeReturning(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		_, _ = io.WriteString(w, "done")
	})
	var cleanedUpWhileServing atomic.Bool
	inFlight := atomic.Bool{}
	inFlight.Store(true)
	addr, stop, done := startServe(t, h, 5*time.Second, func(context.Context) error {
		cleanedUpWhileServing.Store(inFlight.Load())
		return nil
	})

	type result struct {
		body string
		err  error
	}
	got := make(chan result, 1)
	reqErr := make(chan error, 1)
	go func() {
		resp, err := get(addr)
		if err != nil {
			reqErr <- err
			got <- result{err: err}
			return
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		got <- result{string(b), err}
	}()
	waitStarted(t, started, reqErr)

	stop() // the stop signal arrives mid-request

	// New connections are refused once shutdown begins
	deadline := time.Now().Add(2 * time.Second)
	for {
		c, err := net.DialTimeout("tcp", addr[len("http://"):], 100*time.Millisecond)
		if err != nil {
			break
		}
		_ = c.Close()
		if time.Now().After(deadline) {
			t.Fatal("still accepting connections after the stop signal")
		}
		time.Sleep(10 * time.Millisecond)
	}

	select {
	case err := <-done:
		t.Fatalf("serve returned (%v) while a request was still in flight", err)
	default:
	}

	inFlight.Store(false)
	close(release)
	var r result
	select {
	case r = <-got:
	case <-time.After(5 * time.Second):
		t.Fatal("the in-flight request never completed")
	}
	if r.err != nil || r.body != "done" {
		t.Fatalf("in-flight request: body %q, err %v", r.body, r.err)
	}
	if err := waitResult(t, done); err != nil {
		t.Fatalf("serve: %v", err)
	}
	if cleanedUpWhileServing.Load() {
		t.Error("cleanup ran before the in-flight request finished")
	}
}

func TestServeRunsCleanupsInOrderWithADeadline(t *testing.T) {
	var order []int
	cleanup := func(n int) func(context.Context) error {
		return func(ctx context.Context) error {
			if _, ok := ctx.Deadline(); !ok {
				t.Errorf("cleanup %d got no deadline", n)
			}
			order = append(order, n)
			return nil
		}
	}
	_, stop, done := startServe(t, http.NotFoundHandler(), time.Second, cleanup(1), cleanup(2))
	stop()
	if err := waitResult(t, done); err != nil {
		t.Fatalf("serve: %v", err)
	}
	if len(order) != 2 || order[0] != 1 || order[1] != 2 {
		t.Fatalf("cleanup order %v, want [1 2]", order)
	}
}

func TestServeReportsCleanupErrors(t *testing.T) {
	boom := errors.New("boom")
	_, stop, done := startServe(t, http.NotFoundHandler(), time.Second, func(context.Context) error { return boom })
	stop()
	if err := waitResult(t, done); !errors.Is(err, boom) {
		t.Fatalf("got %v, want boom", err)
	}
}

func TestServeGivesUpAfterTheTimeout(t *testing.T) {
	started := make(chan struct{})
	block := make(chan struct{})
	t.Cleanup(func() { close(block) })
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-block
	})
	addr, stop, done := startServe(t, h, 100*time.Millisecond)
	reqErr := make(chan error, 1)
	go func() {
		resp, err := get(addr)
		if err != nil {
			reqErr <- err
			return
		}
		_ = resp.Body.Close()
	}()
	waitStarted(t, started, reqErr)
	stop()
	if err := waitResult(t, done); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("got %v, want a deadline error", err)
	}
}

func TestServeStillCleansUpWhenTheServerFails(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_ = ln.Close() // Serve on a closed listener fails straight away

	cleanedUp := false
	err = serve(context.Background(), &http.Server{Handler: http.NotFoundHandler(), ReadHeaderTimeout: time.Second}, ln, time.Second,
		func(ctx context.Context) error {
			cleanedUp = true
			return nil
		})
	if err == nil || !strings.HasPrefix(err.Error(), "serve: ") {
		t.Fatalf("got %v, want the serve error", err)
	}
	if !cleanedUp {
		t.Error("cleanups were skipped after the server failed")
	}
}

func TestServeNamesTheFailedCleanup(t *testing.T) {
	_, stop, done := startServe(t, http.NotFoundHandler(), time.Second,
		func(context.Context) error { return nil },
		func(context.Context) error { return errors.New("boom") })
	stop()
	if err := waitResult(t, done); err == nil || !strings.Contains(err.Error(), "cleanup 2: boom") {
		t.Fatalf("got %v, want it to name cleanup 2", err)
	}
}
