package app

import (
	"ReviewService/api"
	clients "ReviewService/client"
	dbConfig "ReviewService/config/db"
	config "ReviewService/config/env"
	env "ReviewService/config/env"

	"ReviewService/controllers"
	cronjob "ReviewService/cronJob"
	repo "ReviewService/db/repositories"
	"ReviewService/router"
	"ReviewService/services"
	"ReviewService/servicetoken"
	"fmt"
	"net/http"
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

func (app *Application) Run() error {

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
	authServiceURL, err := env.GetBaseURL("AUTH_SERVICE_URL", api.DefaultAuthServiceURL)
	if err != nil {
		return err
	}
	api.SetAuthServiceURL(authServiceURL)

	db, err := dbConfig.SetupDB()

	if err != nil {
		fmt.Println("Error setting up database:", err)
		return err
	}

	rr := repo.NewReviewRepository(db)
	rs := services.NewReviewService(rr)
	rc := controllers.NewReviewController(rs)
	rRouter := router.NewReviewRouter(rc)

	server := &http.Server{
		Addr:         app.Config.Addr,
		Handler:      router.SetupRouter(internalToken, rRouter),
		ReadTimeout:  10 * time.Second, // Set read timeout to 10 seconds
		WriteTimeout: 10 * time.Second, // Set write timeout to 10 seconds
	}

	fmt.Println("Starting Review Service on", app.Config.Addr)

	// Create dependent services
	repository := repo.NewReviewRepositoryAggRating(db)
	hotelClient := clients.NewHotelClient(hotelServiceURL, internalToken)
	svc := services.NewReviewBatchProcessor(db, repository, hotelClient)

	// Start cron
	mode := env.GetString("APP_MODE", "test")
	cronjob.StartCron(svc, mode)

	return server.ListenAndServe()
}
