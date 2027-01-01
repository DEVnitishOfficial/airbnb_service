package controllers

import (
	"AuthInGo/dto"
	"AuthInGo/models"
	services "AuthInGo/services"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

type fakeRoleService struct {
	services.RoleService // only the methods under test are used
	role                 *models.Role
	err                  error
}

func (f *fakeRoleService) CreateRoleService(string, string) (*models.Role, error) {
	return f.role, f.err
}

func (f *fakeRoleService) UpdateRoleByIdService(int64, string, string) (*models.Role, error) {
	return f.role, f.err
}

func (f *fakeRoleService) DeleteRoleByIdService(int64) error { return f.err }

func (f *fakeRoleService) GetRoleByIdService(int64) (*models.Role, error) {
	return f.role, f.err
}

func withID(req *http.Request, id string) *http.Request {
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("id", id)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

func TestCreateRoleStatusCodes(t *testing.T) {
	stored := &models.Role{RoleId: 4, RoleName: "support", Description: "answers guests"}
	for err, want := range map[error]int{
		nil:                       http.StatusCreated,
		services.ErrRoleNameTaken: http.StatusConflict,
		errors.New("db down"):     http.StatusInternalServerError,
	} {
		rc := NewRoleController(&fakeRoleService{role: stored, err: err})
		rec := httptest.NewRecorder()
		rc.CreateRoleController(rec, withPayload(httptest.NewRequest(http.MethodPost, "/role/create", nil), dto.CreateRoleRequestDto{RoleName: "support"}))
		if rec.Code != want {
			t.Errorf("err %v: status = %d, want %d", err, rec.Code, want)
		}
	}
}

// The created role is a role, not a user-role row with empty user fields.
func TestCreatedRoleHasOnlyRoleFields(t *testing.T) {
	rc := NewRoleController(&fakeRoleService{role: &models.Role{RoleId: 4, RoleName: "support"}})
	rec := httptest.NewRecorder()
	rc.CreateRoleController(rec, withPayload(httptest.NewRequest(http.MethodPost, "/role/create", nil), dto.CreateRoleRequestDto{RoleName: "support"}))

	var body struct {
		Data map[string]any `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Data["roleId"] != float64(4) {
		t.Fatalf("data = %v, want roleId 4", body.Data)
	}
	for _, field := range []string{"userId", "userName", "email"} {
		if _, ok := body.Data[field]; ok {
			t.Errorf("created role has %q: %s", field, strings.TrimSpace(rec.Body.String()))
		}
	}
}

func TestUpdateAndDeleteRoleStatusCodes(t *testing.T) {
	for err, want := range map[error]int{
		nil:                       http.StatusOK,
		services.ErrRoleNotFound:  http.StatusNotFound,
		services.ErrRoleNameTaken: http.StatusConflict,
		errors.New("db down"):     http.StatusInternalServerError,
	} {
		rc := NewRoleController(&fakeRoleService{role: &models.Role{RoleId: 4}, err: err})
		rec := httptest.NewRecorder()
		req := withPayload(withID(httptest.NewRequest(http.MethodPut, "/role/updatebyid/4", nil), "4"), dto.UpdateRoleRequestDto{RoleName: "support"})
		rc.UpdateRoleByIdController(rec, req)
		if rec.Code != want {
			t.Errorf("update, err %v: status = %d, want %d", err, rec.Code, want)
		}
	}
	for err, want := range map[error]int{
		nil:                      http.StatusOK,
		services.ErrRoleNotFound: http.StatusNotFound,
		errors.New("db down"):    http.StatusInternalServerError,
	} {
		rc := NewRoleController(&fakeRoleService{err: err})
		rec := httptest.NewRecorder()
		rc.DeleteRoleByIdController(rec, withID(httptest.NewRequest(http.MethodDelete, "/role/deletebyid/4", nil), "4"))
		if rec.Code != want {
			t.Errorf("delete, err %v: status = %d, want %d", err, rec.Code, want)
		}
	}
}

func TestMissingRoleIs404(t *testing.T) {
	rc := NewRoleController(&fakeRoleService{})
	rec := httptest.NewRecorder()
	rc.GetRoleByIdController(rec, withID(httptest.NewRequest(http.MethodGet, "/role/getbyid/999", nil), "999"))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
}
