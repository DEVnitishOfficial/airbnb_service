package main

import (
	"AuthInGo/app"
	config "AuthInGo/config/env"
	"log"
)

func main() {

	config.Load() // Load environment variables from .env file

	// creating a config object
	cfg := app.NewConfig(":3000") // default port; PORT in .env overrides it

	// created an object of Application struct
	app := app.NewApplication(cfg)

	// Exit non-zero on a startup error (bad config, no database) so the
	// failure is visible to the shell, Docker or the process manager.
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
