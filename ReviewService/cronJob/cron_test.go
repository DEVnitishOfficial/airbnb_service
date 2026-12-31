package cronjob

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

// blockingProcessor's run starts, then waits until release is closed.
type blockingProcessor struct {
	started chan struct{}
	release chan struct{}
	runs    atomic.Int32
}

func newBlockingProcessor() *blockingProcessor {
	return &blockingProcessor{started: make(chan struct{}, 10), release: make(chan struct{})}
}

func (p *blockingProcessor) ProcessPendingRatings(ctx context.Context) error {
	p.runs.Add(1)
	p.started <- struct{}{}
	<-p.release
	return nil
}

func fastStart(t *testing.T) {
	t.Helper()
	prev := initialRunDelay
	initialRunDelay = 10 * time.Millisecond
	t.Cleanup(func() { initialRunDelay = prev })
}

func TestStopWaitsForARunInProgress(t *testing.T) {
	fastStart(t)
	p := newBlockingProcessor()
	r := StartCron(context.Background(), p, "prod")
	<-p.started

	stopped := make(chan error, 1)
	go func() { stopped <- r.Stop(context.Background()) }()

	select {
	case err := <-stopped:
		t.Fatalf("Stop returned (%v) while a run was in progress", err)
	case <-time.After(100 * time.Millisecond):
	}

	close(p.release)
	select {
	case err := <-stopped:
		if err != nil {
			t.Fatalf("Stop: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Stop did not return after the run finished")
	}
}

func TestStopBeforeTheFirstRunSkipsIt(t *testing.T) {
	p := newBlockingProcessor()
	close(p.release)
	r := StartCron(context.Background(), p, "prod") // first run is 2s away
	if err := r.Stop(context.Background()); err != nil {
		t.Fatalf("Stop: %v", err)
	}
	time.Sleep(50 * time.Millisecond)
	if n := p.runs.Load(); n != 0 {
		t.Fatalf("ran %d times after Stop", n)
	}
}

func TestStopGivesUpWhenItsContextEnds(t *testing.T) {
	fastStart(t)
	p := newBlockingProcessor()
	t.Cleanup(func() { close(p.release) })
	r := StartCron(context.Background(), p, "prod")
	<-p.started

	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if err := r.Stop(ctx); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("got %v, want a deadline error", err)
	}
}

// countingProcessor counts runs and returns at once.
type countingProcessor struct{ runs atomic.Int32 }

func (p *countingProcessor) ProcessPendingRatings(context.Context) error {
	p.runs.Add(1)
	return nil
}

func TestTheStopSignalStopsSchedulingBeforeStopIsCalled(t *testing.T) {
	prev := initialRunDelay
	initialRunDelay = time.Hour // only scheduled runs in this test
	t.Cleanup(func() { initialRunDelay = prev })

	p := &countingProcessor{}
	ctx, signal := context.WithCancel(context.Background())
	r := startCron(ctx, p, "@every 1s")
	t.Cleanup(func() { _ = r.Stop(context.Background()) })

	signal() // the stop signal; Stop is not called (the HTTP drain is still going)
	time.Sleep(1500 * time.Millisecond)

	if n := p.runs.Load(); n != 0 {
		t.Fatalf("%d scheduled runs started after the stop signal", n)
	}
}
