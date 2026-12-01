// Package config reads the process settings out of the environment.
//
// Every value has a default that works against the docker-compose stack, so a
// bare `docker compose up` needs no .env file. The defaults are development
// credentials and are safe only because nothing in the stack is exposed beyond
// localhost — see .env.example before putting this on a host.
package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/Zhyizhouu/af/backend/internal/storage"
)

type Config struct {
	// HTTP gateway
	HTTPAddr       string
	AllowedOrigins []string
	MaxUploadBytes int64

	// Temporal
	TemporalHostPort  string
	TemporalNamespace string
	TaskQueue         string

	// Set to run the gateway without Temporal or the object store. The
	// converter then reports itself unavailable, the way the assistant does
	// without a Gemini key. It exists because the assistant needs neither a
	// workflow engine nor a disk, so it can be deployed on hosts that have
	// no persistent storage at all.
	ConverterDisabled bool

	// SeaweedFS, spoken to through its S3 gateway
	S3Endpoint  string
	S3Region    string
	S3AccessKey string
	S3SecretKey string
	S3Bucket    string

	// Firebase, for verifying the caller's ID token
	FirebaseProjectID string
	FirebaseCredsFile string
	FirebaseCredsJSON string
	AuthDisabled      bool
	// The worker's blob sweeper derives its age cutoff from this, so the api
	// and every worker must run with the same value.
	ResultTTL           time.Duration
	WorkerMaxConcurrent int

	PlanRatePer10Min int
	MaxOpenJobs      int

	// How long one assistant request may run before the model call is
	// abandoned. A host with a hard function time limit sets it below that
	// limit so the gateway answers instead of being cut off mid-call.
	PlanTimeout time.Duration

	// Gemini, for the assistant. Empty disables it rather than letting the
	// page offer a button that cannot work.
	GeminiAPIKey string
	GeminiModel  string
}

func Load() (Config, error) {
	c := Config{
		HTTPAddr:            httpAddr(),
		AllowedOrigins:      list("AF_ALLOWED_ORIGINS", "http://localhost:*,https://*.vercel.app"),
		TemporalHostPort:    env("AF_TEMPORAL_HOSTPORT", "temporal:7233"),
		TemporalNamespace:   env("AF_TEMPORAL_NAMESPACE", "default"),
		TaskQueue:           env("AF_TASK_QUEUE", "mp3-convert"),
		ConverterDisabled:   boolean("AF_CONVERTER_DISABLED", false),
		S3Endpoint:          env("AF_S3_ENDPOINT", "http://seaweedfs:8333"),
		S3Region:            env("AF_S3_REGION", "us-east-1"),
		S3AccessKey:         env("AF_S3_ACCESS_KEY", "af-local"),
		S3SecretKey:         env("AF_S3_SECRET_KEY", "af-local-secret"),
		S3Bucket:            env("AF_S3_BUCKET", "af-mp3"),
		FirebaseProjectID:   env("AF_FIREBASE_PROJECT_ID", "af-main"),
		FirebaseCredsFile:   env("AF_FIREBASE_CREDENTIALS_FILE", ""),
		FirebaseCredsJSON:   env("AF_FIREBASE_CREDENTIALS_JSON", ""),
		AuthDisabled:        boolean("AF_AUTH_DISABLED", false),
		WorkerMaxConcurrent: number("AF_WORKER_MAX_CONCURRENT", 2),
		PlanRatePer10Min:    number("AF_PLAN_RATE_PER_10MIN", 20),
		MaxOpenJobs:         number("AF_MAX_OPEN_JOBS", 3),
		GeminiAPIKey:        env("AF_GEMINI_API_KEY", ""),
		GeminiModel:         env("AF_GEMINI_MODEL", ""),
	}

	var err error
	if c.MaxUploadBytes, err = bytesEnv("AF_MAX_UPLOAD_BYTES", 512<<20); err != nil {
		return c, err
	}
	if c.ResultTTL, err = duration("AF_RESULT_TTL", 2*time.Hour); err != nil {
		return c, err
	}
	if c.PlanTimeout, err = duration("AF_PLAN_TIMEOUT", 90*time.Second); err != nil {
		return c, err
	}
	return c, nil
}

func (c Config) StorageOptions() storage.Options {
	return storage.Options{
		Endpoint:  c.S3Endpoint,
		Region:    c.S3Region,
		AccessKey: c.S3AccessKey,
		SecretKey: c.S3SecretKey,
		Bucket:    c.S3Bucket,
	}
}

// httpAddr honours AF_HTTP_ADDR first, then PORT, then :8080.
//
// Container hosts — Cloud Run, Render, Fly — inject PORT and expect the process
// to listen on exactly that. Cloud Run's default happens to be 8080, so without
// this the gateway would appear to work and then fail the moment anything asked
// for a different port, which is the kind of thing that only shows up in the
// one deployment nobody is watching.
func httpAddr() string {
	if v := strings.TrimSpace(os.Getenv("AF_HTTP_ADDR")); v != "" {
		return v
	}
	if port := strings.TrimSpace(os.Getenv("PORT")); port != "" {
		return ":" + port
	}
	return ":8080"
}

func env(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func list(key, fallback string) []string {
	raw := env(key, fallback)
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func boolean(key string, fallback bool) bool {
	v, err := strconv.ParseBool(env(key, strconv.FormatBool(fallback)))
	if err != nil {
		return fallback
	}
	return v
}

func number(key string, fallback int) int {
	v, err := strconv.Atoi(env(key, strconv.Itoa(fallback)))
	if err != nil || v <= 0 {
		return fallback
	}
	return v
}

func bytesEnv(key string, fallback int64) (int64, error) {
	raw := env(key, "")
	if raw == "" {
		return fallback, nil
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || v <= 0 {
		return 0, fmt.Errorf("%s must be a positive byte count, got %q", key, raw)
	}
	return v, nil
}

func duration(key string, fallback time.Duration) (time.Duration, error) {
	raw := env(key, "")
	if raw == "" {
		return fallback, nil
	}
	v, err := time.ParseDuration(raw)
	if err != nil || v <= 0 {
		return 0, fmt.Errorf("%s must be a positive duration, got %q", key, raw)
	}
	return v, nil
}
