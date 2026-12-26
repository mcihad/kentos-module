package main

import "testing"

func TestReadSettings(t *testing.T) {
	values := map[string]string{"DATABASE_URL": "postgres://localhost/app", "PUBLIC_URL": ""}
	read, err := readSettings(func(name string) string { return values[name] })
	if err != nil || read.databaseURL != values["DATABASE_URL"] || read.publicURL != "" || read.port != "8080" {
		t.Errorf("the settings are %+v, %v", read, err)
	}
	values["DATABASE_URL"] = ""
	if _, err := readSettings(func(name string) string { return values[name] }); err == nil {
		t.Error("an empty address of the database is no error")
	}
}
