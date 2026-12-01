package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"log/slog"
	"sync/atomic"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/api/option"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/Zhyizhouu/af/backend/internal/config"
)

const (
	limitTimeout    = 2 * time.Second
	limitCooldown   = 60 * time.Second
	limitCollection = "rateLimits"
)

// bucketStore runs one atomic read-modify-write on uid's token bucket. fn gets
// the stored tokens and last refill time and returns the new token count and
// the verdict; the store persists now as the bucket's last refill time.
type bucketStore interface {
	Update(
		ctx context.Context,
		uid string,
		now time.Time,
		fn func(tokens float64, last time.Time, exists bool) (newTokens float64, allow bool),
	) (bool, error)
}

// firestoreLimiter keeps the plan token buckets in a shared store so the limit
// holds across gateway instances. It fails open to the per-instance limiter:
// each store call gets a 2 s budget, and after an error the store is skipped
// for 60 s so a store outage costs one slow request per cooldown, not one per
// request. A caller's own cancellation does not start the cooldown.
type firestoreLimiter struct {
	store     bucketStore
	capacity  float64
	fallback  *rateLimiter
	log       *slog.Logger
	now       func() time.Time
	skipUntil atomic.Int64
}

func (l *firestoreLimiter) Allow(ctx context.Context, uid string) bool {
	if l.capacity <= 0 {
		return true
	}
	now := l.now()
	if now.UnixNano() < l.skipUntil.Load() {
		return l.fallback.Allow(ctx, uid)
	}
	parent := ctx
	ctx, cancel := context.WithTimeout(ctx, limitTimeout)
	defer cancel()

	allowed, err := l.store.Update(ctx, uid, now, func(tokens float64, last time.Time, exists bool) (float64, bool) {
		if !exists {
			tokens, last = l.capacity, now
		}
		tokens = refill(tokens, last, now, l.capacity)
		if tokens < 1 {
			return tokens, false
		}
		return tokens - 1, true
	})
	if err != nil {
		if parent.Err() != nil {
			return l.fallback.Allow(parent, uid)
		}
		if l.skipUntil.Swap(now.Add(limitCooldown).UnixNano()) <= now.UnixNano() {
			sum := sha256.Sum256([]byte(uid))
			l.log.Warn("shared plan rate limit unavailable, using the per-instance limit for a minute",
				"uid", hex.EncodeToString(sum[:4]), "error", err)
		}
		return l.fallback.Allow(ctx, uid)
	}
	return allowed
}

// firestoreStore implements bucketStore on one rateLimits document per uid.
type firestoreStore struct {
	client *firestore.Client
}

func (s *firestoreStore) Update(
	ctx context.Context,
	uid string,
	now time.Time,
	fn func(tokens float64, last time.Time, exists bool) (float64, bool),
) (bool, error) {
	ref := s.client.Collection(limitCollection).Doc(uid)
	var allowed bool
	err := s.client.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		var tokens float64
		var last time.Time
		snap, err := tx.Get(ref)
		exists := err == nil
		if exists {
			if v, ok := snap.Data()["tokens"].(float64); ok {
				tokens = v
			}
			if v, ok := snap.Data()["updatedAt"].(time.Time); ok {
				last = v
			}
		} else if !isNotFound(err) {
			return err
		}
		var next float64
		next, allowed = fn(tokens, last, exists)
		return tx.Set(ref, map[string]any{"tokens": next, "updatedAt": now})
	})
	return allowed, err
}

// NewFirestorePlanLimiter builds a PlanLimiter backed by Firestore. The
// credentials JSON wins over the credentials file; with neither it returns
// nil, false, nil so the caller keeps the per-instance limiter.
func NewFirestorePlanLimiter(
	ctx context.Context,
	cfg config.Config,
	log *slog.Logger,
) (PlanLimiter, bool, error) {
	var opt option.ClientOption
	switch {
	case cfg.FirebaseCredsJSON != "":
		opt = option.WithCredentialsJSON([]byte(cfg.FirebaseCredsJSON))
	case cfg.FirebaseCredsFile != "":
		opt = option.WithCredentialsFile(cfg.FirebaseCredsFile)
	default:
		return nil, false, nil
	}
	client, err := firestore.NewClient(ctx, cfg.FirebaseProjectID, opt)
	if err != nil {
		return nil, false, err
	}
	return &firestoreLimiter{
		store:    &firestoreStore{client: client},
		capacity: float64(cfg.PlanRatePer10Min),
		fallback: newRateLimiter(cfg.PlanRatePer10Min),
		log:      log,
		now:      time.Now,
	}, true, nil
}

func isNotFound(err error) bool {
	return status.Code(err) == codes.NotFound
}

// UseSharedPlanLimit installs the Firestore plan limiter on s when credentials
// are configured, and otherwise leaves the per-instance limiter in place.
func UseSharedPlanLimit(ctx context.Context, s *Server, cfg config.Config, log *slog.Logger) {
	limiter, ok, err := NewFirestorePlanLimiter(ctx, cfg, log)
	switch {
	case err != nil:
		log.Error("plan rate limit stays per instance: shared limiter failed", "error", err)
	case !ok:
		log.Info("plan rate limit is per instance: set AF_FIREBASE_CREDENTIALS_JSON to share it")
	default:
		s.SetPlanLimiter(limiter)
		log.Info("plan rate limit shared through Firestore")
	}
}
