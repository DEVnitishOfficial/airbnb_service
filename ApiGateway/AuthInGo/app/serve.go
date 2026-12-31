package app

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"time"
)

// ShutdownTimeout bounds how long in-flight requests (and background jobs) get
// to finish after a stop signal. Keep it below the container's grace period
// (stop_grace_period in docker-compose.yml), after which Docker kills the
// process outright.
const ShutdownTimeout = 10 * time.Second

// serve runs srv on ln until ctx is cancelled (a stop signal), then shuts down
// gracefully: it stops accepting connections, waits for in-flight requests,
// then runs each cleanup in order, all within one timeout. It returns early if
// the server fails on its own.
func serve(ctx context.Context, srv *http.Server, ln net.Listener, timeout time.Duration, cleanups ...func(context.Context) error) error {
	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.Serve(ln) }()

	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
	}
	log.Println("Stop signal received, shutting down")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	var errs []error
	if err := srv.Shutdown(shutdownCtx); err != nil {
		errs = append(errs, fmt.Errorf("http shutdown: %w", err))
	}
	if err := <-serveErr; err != nil && !errors.Is(err, http.ErrServerClosed) {
		errs = append(errs, err)
	}
	for _, cleanup := range cleanups {
		if err := cleanup(shutdownCtx); err != nil {
			errs = append(errs, err)
		}
	}
	if err := errors.Join(errs...); err != nil {
		return err
	}
	log.Println("Shutdown complete")
	return nil
}
