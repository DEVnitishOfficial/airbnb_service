package controllers

import (
	"AuthInGo/dto"
	"AuthInGo/models"
	"AuthInGo/requestctx"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

// fakeUserService returns users with every field filled, so a test can see if
// a response includes something it should not.
type fakeUserService struct {
	requestedID string
}

func fullUser(id int64) *models.User {
	return &models.User{
		ID:       id,
		Username: "user" + strconv.FormatInt(id, 10),
		Email:    "user" + strconv.FormatInt(id, 10) + "@example.com",
		Password: "$2a$10$hash",
	}
}

func (f *fakeUserService) GetUserById(id string) (*models.User, error) {
	f.requestedID = id
	n, err := strconv.ParseInt(id, 10, 64)
	if err != nil {
		return nil, err
	}
	return fullUser(n), nil
}

func (f *fakeUserService) GetBulkUserInfoByIdsService(ids []int64) (map[int64]*models.User, error) {
	users := make(map[int64]*models.User, len(ids))
	for _, id := range ids {
		users[id] = fullUser(id)
	}
	return users, nil
}

func (f *fakeUserService) GetAllUserService() ([]*models.User, error) {
	return nil, errors.New("not used")
}

func (f *fakeUserService) CreateUser(*dto.CreateUserRequestDto) (*models.User, error) {
	return nil, errors.New("not used")
}

func (f *fakeUserService) LoginUser(*dto.LoginUserRequestDto) (string, error) {
	return "", errors.New("not used")
}

func signedIn(req *http.Request, userID string) *http.Request {
	return req.WithContext(requestctx.WithUser(req.Context(), userID, "user"+userID+"@example.com"))
}

func TestGetProfileIgnoresRequestedID(t *testing.T) {
	svc := &fakeUserService{}
	uc := NewUserController(svc)

	req := signedIn(httptest.NewRequest(http.MethodGet, "/profile?id=99", nil), "5")
	rec := httptest.NewRecorder()
	uc.GetProfile(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if svc.requestedID != "5" {
		t.Fatalf("profile loaded user %q, want the caller 5", svc.requestedID)
	}
}

func TestGetUserByIdRequiresID(t *testing.T) {
	uc := NewUserController(&fakeUserService{})
	rec := httptest.NewRecorder()
	uc.GetUserById(rec, signedIn(httptest.NewRequest(http.MethodGet, "/getbyid", nil), "5"))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
}

func TestUserResponsesNeverIncludeThePasswordHash(t *testing.T) {
	uc := NewUserController(&fakeUserService{})
	rec := httptest.NewRecorder()
	uc.GetUserById(rec, signedIn(httptest.NewRequest(http.MethodGet, "/getbyid?id=5", nil), "5"))
	if body := rec.Body.String(); strings.Contains(body, "hash") || strings.Contains(strings.ToLower(body), "password") {
		t.Fatalf("response leaks the password field: %s", body)
	}
}

func bulkRequest(ids string) *http.Request {
	return signedIn(httptest.NewRequest(http.MethodPost, "/getbulkinfobyids", strings.NewReader(ids)), "5")
}

func TestBulkUserInfoReturnsPublicFieldsOnly(t *testing.T) {
	uc := NewUserController(&fakeUserService{})
	rec := httptest.NewRecorder()
	uc.GetBulkUserInfoByIdsController(rec, bulkRequest("[1,2]"))

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Data map[string]map[string]any `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Data) != 2 {
		t.Fatalf("got %d users, want 2", len(resp.Data))
	}
	for id, user := range resp.Data {
		if len(user) != 2 || user["id"] == nil || user["username"] == nil {
			t.Fatalf("user %s has fields %v, want only id and username", id, user)
		}
	}
}

func TestBulkUserInfoRejectsEmptyAndOversizedRequests(t *testing.T) {
	ids := make([]string, dto.MaxBulkUserIDs+1)
	for i := range ids {
		ids[i] = strconv.Itoa(i + 1)
	}
	for name, body := range map[string]string{
		"empty":    "[]",
		"too many": "[" + strings.Join(ids, ",") + "]",
	} {
		t.Run(name, func(t *testing.T) {
			uc := NewUserController(&fakeUserService{})
			rec := httptest.NewRecorder()
			uc.GetBulkUserInfoByIdsController(rec, bulkRequest(body))
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", rec.Code)
			}
		})
	}
}
