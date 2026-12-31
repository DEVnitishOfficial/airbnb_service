package main

import (
	"AuthInGo/app"
	config "AuthInGo/config/env"
	"log"
	"os"
)

func main() {

	config.Load() // Load environment variables from .env file

	// creating a config object
	cfg := app.NewConfig(":3000") // default port; PORT in .env overrides it

	// Docker's healthcheck: the runtime image has no shell or curl
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		if err := app.ProbeReady(cfg.Addr); err != nil {
			log.Fatal(err)
		}
		return
	}

	// created an object of Application struct
	app := app.NewApplication(cfg)

	// Exit non-zero on a startup error (bad config, no database) so the
	// failure is visible to the shell, Docker or the process manager.
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
