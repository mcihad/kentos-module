package main

import (
	"cmp"
	"errors"
)

// settings come from the environment. kentos.module.json names the same variables.
type settings struct {
	databaseURL string
	// port is another one only on the computer of a developer.
	port string
	// publicURL is the address in the browsers of the users. It is empty until an administrator of KentOS opens one.
	publicURL string
	// The first user of the application. Only "migrate" needs them.
	adminLogin, adminPassword string
}

// readSettings treats an empty text like a missing variable, because KentOS gives an empty text to a variable without a value.
func readSettings(get func(string) string) (settings, error) {
	read := settings{
		databaseURL: get("DATABASE_URL"), port: cmp.Or(get("PORT"), "8080"), publicURL: get("PUBLIC_URL"),
		adminLogin: get("ADMIN_LOGIN"), adminPassword: get("ADMIN_PASSWORD"),
	}
	if read.databaseURL == "" {
		return read, errors.New("the variable DATABASE_URL is missing")
	}
	return read, nil
}
