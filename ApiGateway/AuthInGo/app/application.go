package app

import (
	dbConfig "AuthInGo/config/db"
	config "AuthInGo/config/env"
	"AuthInGo/controllers"
	repo "AuthInGo/db/repositories"
	"AuthInGo/gateway"
	"AuthInGo/middlewares"
	"AuthInGo/notify"
	"AuthInGo/router"
	service "AuthInGo/services"
	"AuthInGo/servicetoken"
	"AuthInGo/token"
	"AuthInGo/utils"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

type Config struct {
	Addr string // port
}

type Application struct {
	Config Config
}

// constructor for config
func NewConfig(addr string) Config {
	port := config.GetString("PORT", addr) // PORT from .env, else the default passed in
	return Config{
		Addr: port,
	}
}

// constructor for Application
func NewApplication(config Config) *Application {
	return &Application{
		Config: config, // here we pass the config to Application struct
	}
}

func (app *Application) Run() (err error) {

	// Validate the token config before anything else: a missing or weak
	// JWT_SECRET must stop the service, not let it start insecurely.
	tokens, err := token.NewManagerFromEnv()
	if err != nil {
		return fmt.Errorf("token config: %w", err)
	}

	// The services reject requests without the internal token, so a gateway
	// without one could forward nothing: refuse to start instead.
	internalToken, err := servicetoken.FromEnv()
	if err != nil {
		return fmt.Errorf("service token config: %w", err)
	}

	// Where each backend service lives; a malformed URL stops startup here
	upstreams, err := gateway.UpstreamsFromEnv()
	if err != nil {
		return fmt.Errorf("upstream config: %w", err)
	}

	// Which browser origins may call the gateway; a malformed origin stops startup
	limits, err := middlewares.RateLimitsFromEnv()
	if err != nil {
		return fmt.Errorf("rate limit config: %w", err)
	}
	limits.ExemptServices(internalToken)
	cors, err := middlewares.CORSFromEnv()
	if err != nil {
		return fmt.Errorf("cors config: %w", err)
	}

	db, err := dbConfig.SetupDB()

	if err != nil {
		slog.Error("Error setting up database", "err", err)
		return err
	}
	// Runs after serve returns, so in-flight requests finish before the pool closes
	defer func() {
		if cerr := db.Close(); cerr != nil {
			err = errors.Join(err, fmt.Errorf("close database: %w", cerr))
		}
	}()

	ur := repo.NewUserRepository(db)
	rr := repo.NewRoleRepository(db)
	pr := repo.NewPermissionRepository(db)
	rpr := repo.NewRolePermissionRepository(db)
	urr := repo.NewUserRoleRepository(db)

	// One Authenticator for the whole app: role checks reuse this repository
	// and therefore the single database pool opened above.
	auth := middlewares.NewAuthenticator(tokens, urr)

	us := service.NewUserService(ur, tokens, notify.NewClient(upstreams.Notification, internalToken))
	rs := service.NewRoleService(rr)
	ps := service.NewPermissionService(pr)
	rps := service.NewRolePermissionService(rpr)
	urs := service.NewUserRolesService(urr)

	uc := controllers.NewUserController(us)
	rc := controllers.NewRoleController(rs)
	pc := controllers.NewPermissionController(ps)
	rpc := controllers.NewRolePermissionController(rps)
	urc := controllers.NewUserRoleController(urs)

	uRouter := router.NewUserRouter(*uc, auth, internalToken)
	rRouter := router.NewRoleRouter(*rc, auth)
	pRouter := router.NewPermissionRouter(*pc, auth)
	rpRouter := router.NewRolePermissionRouter(*rpc, auth)
	urRouter := router.NewUserRoleRouter(*urc, auth)

	//returning reference of the created server
	server := &http.Server{
		// below is the configuration of the server
		Addr:        app.Config.Addr,
		Handler:     router.SetUpRouter(cors, limits.Middleware, controllers.ReadyHandler(db), auth, internalToken, gateway.DefaultServices(upstreams), uRouter, rRouter, pRouter, rpRouter, urRouter),
		ReadTimeout: 10 * time.Second,
		// Proxied calls give up after utils.UpstreamTimeout, so a slow
		// service gets a 504 before this closes the connection.
		WriteTimeout: utils.UpstreamTimeout + 2*time.Second,
	}
	// SIGTERM is what docker stop and orchestrators send; SIGINT is Ctrl+C
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	ln, err := net.Listen("tcp", server.Addr)
	if err != nil {
		return fmt.Errorf("listen on %s: %w", server.Addr, err)
	}
	slog.Debug("Starting server on http://localhost", "value", app.Config.Addr)

	return serve(ctx, server, ln, ShutdownTimeout)
}
