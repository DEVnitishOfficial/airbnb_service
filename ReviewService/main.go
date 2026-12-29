package main

import (
	"ReviewService/app"
	config "ReviewService/config/env"
	"log"

	_ "github.com/go-sql-driver/mysql"
)

func main() {
	log.Println("Loading environment variables from .env file")
	config.Load()
	cfg := app.NewConfig()
	application := app.NewApplication(cfg)

	// A startup failure (bad config, no database) must exit non-zero, not silently
	if err := application.Run(); err != nil {
		log.Fatal(err)
	}
}
