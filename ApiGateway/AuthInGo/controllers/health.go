package controllers

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"time"
)

// readyCheckTimeout bounds how long the database may take to answer a readiness probe
const readyCheckTimeout = 2 * time.Second

// Pinger is what a readiness probe checks; *sql.DB satisfies it.
type Pinger interface {
	PingContext(ctx context.Context) error
}

func writeHealth(w http.ResponseWriter, status int, body map[string]any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

// HealthHandler answers liveness probes: the process is up. It touches no
// dependency, so a database outage does not get the container restarted.
func HealthHandler(w http.ResponseWriter, _ *http.Request) {
	writeHealth(w, http.StatusOK, map[string]any{"success": true, "status": "ok"})
}

// ReadyHandler answers readiness probes: 200 when the database answers in time,
// 503 otherwise, so traffic and `docker compose up --wait` wait for it.
// The reason for a failure goes to the log, not to the caller.
func ReadyHandler(db Pinger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), readyCheckTimeout)
		defer cancel()
		if err := db.PingContext(ctx); err != nil {
			log.Printf("Readiness check database failed: %v", err)
			writeHealth(w, http.StatusServiceUnavailable, map[string]any{
				"success": false, "checks": map[string]string{"database": "failed"},
			})
			return
		}
		writeHealth(w, http.StatusOK, map[string]any{
			"success": true, "checks": map[string]string{"database": "ok"},
		})
	}
}
