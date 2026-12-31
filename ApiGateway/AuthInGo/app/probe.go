package app

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// probeTimeout bounds one readiness probe, below Docker's healthcheck timeout
const probeTimeout = 4 * time.Second

// ProbeReady asks this service's own /ready on addr (":3000" or "3000") and
// returns an error unless it answers 200. The runtime image has no shell or
// curl, so Docker's healthcheck runs the binary with "healthcheck" instead.
func ProbeReady(addr string) error {
	port := addr[strings.LastIndex(addr, ":")+1:]
	ctx, cancel := context.WithTimeout(context.Background(), probeTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+port+"/ready", nil)
	if err != nil {
		return err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("/ready answered %d", res.StatusCode)
	}
	return nil
}
