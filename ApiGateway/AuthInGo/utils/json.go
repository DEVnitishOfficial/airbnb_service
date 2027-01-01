package utils

import (
	"encoding/json"
	"net/http"

	"AuthInGo/logging"

	"github.com/go-playground/validator/v10"
)

var Validator *validator.Validate

func init() {
	Validator = NewValidator()
}

func NewValidator() *validator.Validate {
	return validator.New(validator.WithRequiredStructEnabled())
}

func WriteJSONResponse(w http.ResponseWriter, status int, data any) error {
	// set the content type to the application json
	w.Header().Set("Content-type", "application/json")
	w.WriteHeader(status)
	// encode the data as josn and write it to the response
	return json.NewEncoder(w).Encode(data)
}

// Every service answers in one envelope:
//
//	{ "success": true,  "message": "...", "data": ... }
//	{ "success": false, "message": "...", "error": { "code": "NOT_FOUND", "details": "..." } }
//
// code is stable for clients to branch on; message is for people.

// SuccessResponse is the envelope of a successful answer.
type SuccessResponse struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
	Data    any    `json:"data"`
}

// ErrorBody says what went wrong, for a client to act on.
type ErrorBody struct {
	Code    string `json:"code"`
	Details string `json:"details,omitempty"`
}

// ErrorResponse is the envelope of a failed answer.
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
	case http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout:
		return "UNAVAILABLE"
	}
	if status >= 500 {
		return "INTERNAL_ERROR"
	}
	return "BAD_REQUEST"
}

func WriteJSONSuccessResponse(w http.ResponseWriter, status int, message string, data any) error {
	return WriteJSONResponse(w, status, SuccessResponse{Success: true, Message: message, Data: data})
}

// WriteJSONErrorResponse answers with the error envelope. err's text goes to
// the client as details only for a 4xx (the client's mistake); a 5xx says
// nothing about the server's internals; its cause goes to the request's
// access log line instead.
func WriteJSONErrorResponse(w http.ResponseWriter, status int, message string, err error) error {
	body := ErrorBody{Code: ErrorCode(status)}
	if err != nil && status < 500 {
		body.Details = err.Error()
	}
	if status >= 500 {
		logging.RecordError(w, err)
	}
	return WriteJSONResponse(w, status, ErrorResponse{Success: false, Message: message, Error: body})
}

// WriteError answers with the error envelope and no details.
func WriteError(w http.ResponseWriter, status int, message string) {
	_ = WriteJSONErrorResponse(w, status, message, nil)
}

// ReadJSONBody decodes the request body into result. It never logs the body:
// sign-up and login bodies carry plaintext passwords.
func ReadJSONBody(r *http.Request, result any) error {
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	return decoder.Decode(result)
}
