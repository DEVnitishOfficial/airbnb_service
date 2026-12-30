package utils

import (
	"encoding/json"
	"net/http"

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

func WriteJSONSuccessResponse(w http.ResponseWriter, status int, message string, data any) error {

	// here map is a hash table in go, it's similir to object in js
	// map[string]any ----> key is string and value is of type any, it can be(string, int, bool, struct, etc)
	response := map[string]any{}

	response["status"] = "success"
	response["message"] = message
	response["data"] = data
	return WriteJSONResponse(w, status, response)

}

func WriteJSONErrorResponse(w http.ResponseWriter, status int, message string, err error) error {
	response := map[string]any{}

	response["status"] = "error"
	response["message"] = message
	response["error"] = err.Error()
	return WriteJSONResponse(w, status, response)
}

// ReadJSONBody decodes the request body into result. It never logs the body:
// sign-up and login bodies carry plaintext passwords.
func ReadJSONBody(r *http.Request, result any) error {
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	return decoder.Decode(result)
}
