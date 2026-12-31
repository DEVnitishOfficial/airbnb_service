package cronjob

import (
	"ReviewService/services"
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/robfig/cron/v3"
)

// jobTimeout bounds one rating run, so a stuck run can't pile up behind the next.
const jobTimeout = time.Minute

// initialRunDelay gives the service a moment to start before the first run.
var initialRunDelay = 2 * time.Second

// Runner is the rating cron. Stop it before closing the database.
type Runner struct {
	cron    *cron.Cron
	initial sync.WaitGroup
	cancel  context.CancelFunc
}

// StartCron schedules ProcessPendingRatings and runs it once shortly after
// startup. Cancelling ctx (the stop signal) schedules no more runs and skips
// that first run if it has not started yet; a run already going continues, and
// Stop waits for it.
func StartCron(ctx context.Context, svc services.ReviewBatchProcessor, mode string) *Runner {
	schedule := "@every 30s"
	if mode == "prod" {
		schedule = "@hourly"
	}
	return startCron(ctx, svc, schedule)
}

func startCron(ctx context.Context, svc services.ReviewBatchProcessor, schedule string) *Runner {
	// starts a new cron job with UTC timezone regardless of server timezone
	c := cron.New(cron.WithLocation(time.UTC))

	run := func() {
		// A run gets its own deadline and is not cancelled by shutdown: stopping
		// halfway through applying ratings would leave them partly applied.
		// Stop waits for it instead.
		runCtx, cancel := context.WithTimeout(context.Background(), jobTimeout)
		defer cancel()
		if err := svc.ProcessPendingRatings(runCtx); err != nil {
			log.Println("ProcessPendingRatings error:", err)
		}
	}

	if _, err := c.AddFunc(schedule, run); err != nil {
		log.Fatal(err)
	}

	c.Start()
	log.Printf("⏰ Cron started with schedule: %s\n", schedule)

	ctx, cancel := context.WithCancel(ctx)
	r := &Runner{cron: c, cancel: cancel}

	// Stop scheduling as soon as the stop signal arrives, not only when Stop is
	// called after the HTTP drain: a run starting during the drain might not
	// finish before the process exits.
	go func() {
		<-ctx.Done()
		c.Stop()
	}()

	r.initial.Add(1)
	go func() {
		defer r.initial.Done()
		select {
		case <-ctx.Done():
			return // shutting down before the first run started
		case <-time.After(initialRunDelay):
		}
		log.Println("Initial run of ProcessPendingRatings...")
		run()
	}()
	return r
}

// Stop schedules no more runs and waits for any run in progress to finish, or
// for ctx to end, whichever comes first.
func (r *Runner) Stop(ctx context.Context) error {
	r.cancel()
	// Safe to call again after the stop-signal goroutine did: the returned
	// context is done once running jobs have returned.
	cronDone := r.cron.Stop()

	initialDone := make(chan struct{})
	go func() {
		r.initial.Wait()
		close(initialDone)
	}()

	for _, done := range []<-chan struct{}{cronDone.Done(), initialDone} {
		select {
		case <-done:
		case <-ctx.Done():
			return fmt.Errorf("stop rating cron: waiting for a run in progress: %w", ctx.Err())
		}
	}
	log.Println("Cron stopped")
	return nil
}
