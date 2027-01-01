package main

import (
	"ReviewService/app"
	config "ReviewService/config/env"
	"log"
	"os"

	_ "github.com/go-sql-driver/mysql"
)

func main() {
	log.Println("Loading environment variables from .env file")
	config.Load()
	cfg := app.NewConfig()

	// Docker's healthcheck: the runtime image has no shell or curl
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		if err := app.ProbeReady(cfg.Addr); err != nil {
			log.Fatal(err)
		}
		return
	}
	application := app.NewApplication(cfg)

	// A startup failure (bad config, no database) must exit non-zero, not silently
	if err := application.Run(); err != nil {
		log.Fatal(err)
	}
}
