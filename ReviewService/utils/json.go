package utils

import (
	"encoding/json"
	"net/http"

	"ReviewService/logging"
)

// Every service answers in one envelope:
//
//	{ "success": true,  "message": "...", "data": ... }
//	{ "success": false, "message": "...", "error": { "code": "NOT_FOUND", "details": "..." } }
//
// code is stable for clients to branch on; message is for people.

type SuccessResponse struct {
	Success bool        `json:"success"`
	Message string      `json:"message"`
	Data    interface{} `json:"data"`
}

// ErrorBody says what went wrong, for a client to act on.
type ErrorBody struct {
	Code    string `json:"code"`
	Details string `json:"details,omitempty"`
}

type ErrorResponse struct {
	Success bool      `json:"success"`
	Message string    `json:"message"`
	Error   ErrorBody `json:"error"`
}

// ErrorCode names an HTTP status for clients: the same in every service.
func ErrorCode(status int) string {
	switch status {
	case http.StatusBadRequest:
		return "BAD_REQUEST"
	case http.StatusUnauthorized:
		return "UNAUTHORIZED"
	case http.StatusForbidden:
		return "FORBIDDEN"
	case http.StatusNotFound:
		return "NOT_FOUND"
	case http.StatusConflict:
		return "CONFLICT"
	case http.StatusTooManyRequests:
		return "RATE_LIMITED"
	case http.StatusServiceUnavailable:
		return "UNAVAILABLE"
	}
	if status >= 500 {
		return "INTERNAL_ERROR"
	}
	return "BAD_REQUEST"
}

func writeJSON(w http.ResponseWriter, statusCode int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(statusCode)
	_ = json.NewEncoder(w).Encode(body)
}

func WriteJsonSuccessResponse(w http.ResponseWriter, statusCode int, message string, data interface{}) {
	writeJSON(w, statusCode, SuccessResponse{Success: true, Message: message, Data: data})
}

// WriteJsonErrorResponse answers with the error envelope. err's text goes to
// the client as details only for a 4xx (the client's mistake); a 5xx says
// nothing about the server's internals; its cause goes to the request's
// access log line instead.
func WriteJsonErrorResponse(w http.ResponseWriter, statusCode int, message string, err error) {
	body := ErrorBody{Code: ErrorCode(statusCode)}
	if err != nil && statusCode < 500 {
		body.Details = err.Error()
	}
	if statusCode >= 500 {
		logging.RecordError(w, err)
	}
	writeJSON(w, statusCode, ErrorResponse{Success: false, Message: message, Error: body})
}
