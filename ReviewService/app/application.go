package app

import (
	"ReviewService/api"
	clients "ReviewService/client"
	dbConfig "ReviewService/config/db"
	config "ReviewService/config/env"
	env "ReviewService/config/env"
	"log/slog"

	"ReviewService/controllers"
	cronjob "ReviewService/cronJob"
	repo "ReviewService/db/repositories"
	"ReviewService/router"
	"ReviewService/services"
	"ReviewService/servicetoken"
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

// Config holds the configuration for the server.
type Config struct {
	Addr string // PORT
}

type Application struct {
	Config Config
}

// Constructor for Config
func NewConfig() Config {

	port := config.GetString("PORT", ":8081")

	return Config{
		Addr: port,
	}
}

// Constructor for Application
func NewApplication(cfg Config) *Application {
	return &Application{
		Config: cfg,
	}
}

func (app *Application) Run() (err error) {

	// Refuse to start without the internal token rather than serve the
	// review routes to anyone who can reach this port.
	internalToken, err := servicetoken.FromEnv()
	if err != nil {
		return fmt.Errorf("service token config: %w", err)
	}

	// Where the other services live; a malformed URL stops startup here
	hotelServiceURL, err := env.GetBaseURL("HOTEL_SERVICE_URL", "http://localhost:3001/api/v1")
	if err != nil {
		return err
	}
	bookingServiceURL, err := env.GetBaseURL("BOOKING_SERVICE_URL", "http://localhost:3005")
	if err != nil {
		return err
	}
	authServiceURL, err := env.GetBaseURL("AUTH_SERVICE_URL", api.DefaultAuthServiceURL)
	if err != nil {
		return err
	}
	api.SetAuthServiceURL(authServiceURL)
	api.SetInternalToken(internalToken)

	db, err := dbConfig.SetupDB()

	if err != nil {
		slog.Error("Error setting up database", "err", err)
		return err
	}
	// Runs after serve returns: requests and the cron finish before the pool closes
	defer func() {
		if cerr := db.Close(); cerr != nil {
			err = errors.Join(err, fmt.Errorf("close database: %w", cerr))
		}
	}()

	rr := repo.NewReviewRepository(db)
	rs := services.NewReviewService(rr, clients.NewBookingClient(bookingServiceURL, internalToken))
	rc := controllers.NewReviewController(rs)
	rRouter := router.NewReviewRouter(rc)

	server := &http.Server{
		Addr:         app.Config.Addr,
		Handler:      router.SetupRouter(internalToken, controllers.ReadyHandler(db), rRouter),
		ReadTimeout:  10 * time.Second, // Set read timeout to 10 seconds
		WriteTimeout: 10 * time.Second, // Set write timeout to 10 seconds
	}

	// SIGTERM is what docker stop and orchestrators send; SIGINT is Ctrl+C
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	ln, err := net.Listen("tcp", server.Addr)
	if err != nil {
		return fmt.Errorf("listen on %s: %w", server.Addr, err)
	}
	slog.Debug("Starting Review Service on", "value", app.Config.Addr)

	// Create dependent services
	repository := repo.NewReviewRepositoryAggRating(db)
	hotelClient := clients.NewHotelClient(hotelServiceURL, internalToken)
	svc := services.NewReviewBatchProcessor(db, repository, hotelClient)

	// Start cron
	mode := env.GetString("APP_MODE", "test")
	ratings := cronjob.StartCron(ctx, svc, mode)

	// On a stop signal: drain HTTP requests, then wait for a rating run in progress
	return serve(ctx, server, ln, ShutdownTimeout, ratings.Stop)
}
