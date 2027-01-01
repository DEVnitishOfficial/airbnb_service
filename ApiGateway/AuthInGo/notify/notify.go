// Package notify asks NotificationService to email users.
package notify

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"
)

// sendTimeout bounds one request to NotificationService. It only queues the
// mail, so this is generous.
const sendTimeout = 5 * time.Second

// Mail is one email, as NotificationService's POST /api/v1/emails takes it.
type Mail struct {
	To         string         `json:"to"`
	Subject    string         `json:"subject"`
	TemplateID string         `json:"templateId"`
	Params     map[string]any `json:"params"`
}

// Client queues mail with NotificationService.
type Client struct {
	baseURL       string
	internalToken string
	http          *http.Client
}

// NewClient talks to NotificationService at baseURL (scheme://host[:port]),
// sending the internal token it requires.
func NewClient(baseURL, internalToken string) *Client {
	return &Client{baseURL: baseURL, internalToken: internalToken, http: &http.Client{
		Timeout: sendTimeout,
		// Never follow a redirect: Go would send X-Internal-Token (and the
		// mail) on to wherever it points. A redirect fails the send instead.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// Send queues one mail; NotificationService sends it, with retries, afterwards.
func (c *Client) Send(ctx context.Context, m Mail) error {
	body, err := json.Marshal(m)
	if err != nil {
		return fmt.Errorf("encode mail: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/api/v1/emails", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Token", c.internalToken)
	res, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("queue mail: %w", err)
	}
	defer func() {
		if err := res.Body.Close(); err != nil {
			slog.Debug("closing the notification response failed", "err", err)
		}
	}()
	if res.StatusCode != http.StatusAccepted {
		return fmt.Errorf("queue mail: NotificationService answered %d", res.StatusCode)
	}
	return nil
}

// SendWelcome queues the welcome mail in the background: signup has already
// succeeded and must not wait for, or fail because of, the mail. A failure is
// logged without the address.
func (c *Client) SendWelcome(email, name string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), sendTimeout)
		defer cancel()
		err := c.Send(ctx, Mail{
			To:         email,
			Subject:    "Welcome aboard",
			TemplateID: "welcome",
			Params:     map[string]any{"name": name},
		})
		if err != nil {
			slog.Error("welcome mail not queued", "err", err)
		}
	}()
}
