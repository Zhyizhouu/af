package httpapi

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/Zhyizhouu/af/backend/internal/config"
)

type fakeStore struct {
	tokens float64
	last   time.Time
	exists bool
	err    error
	calls  int
}

func (f *fakeStore) Update(
	_ context.Context,
	_ string,
	now time.Time,
	fn func(float64, time.Time, bool) (float64, bool),
) (bool, error) {
	f.calls++
	if f.err != nil {
		return false, f.err
	}
	next, allow := fn(f.tokens, f.last, f.exists)
	f.tokens, f.exists, f.last = next, true, now
	return allow, nil
}

func testLimiter(store bucketStore, capacity int) *firestoreLimiter {
	clock := time.Unix(1000, 0)
	return testLimiterAt(store, capacity, &clock)
}

func testLimiterAt(store bucketStore, capacity int, clock *time.Time) *firestoreLimiter {
	return &firestoreLimiter{
		store:    store,
		capacity: float64(capacity),
		fallback: newRateLimiter(capacity),
		log:      slog.New(slog.NewTextHandler(io.Discard, nil)),
		now:      func() time.Time { return *clock },
	}
}

func TestRefill(t *testing.T) {
	now := time.Unix(1000, 0)
	if got := refill(20, now, now.Add(rateWindow), 20); got != 20 {
		t.Fatalf("full bucket = %v, want 20", got)
	}
	if got := refill(0, now, now.Add(rateWindow/2), 20); got != 10 {
		t.Fatalf("half window = %v, want 10", got)
	}
}

func TestFirestoreLimiterAllowsCapacityThenDenies(t *testing.T) {
	l := testLimiter(&fakeStore{}, 3)
	for i := 0; i < 3; i++ {
		if !l.Allow(context.Background(), "u") {
			t.Fatalf("call %d denied", i)
		}
	}
	if l.Allow(context.Background(), "u") {
		t.Fatal("call past capacity allowed")
	}
}

func TestFirestoreLimiterFallsBackOnStoreError(t *testing.T) {
	l := testLimiter(&fakeStore{err: errors.New("down")}, 1)
	if !l.Allow(context.Background(), "u") {
		t.Fatal("first fallback call denied")
	}
	if l.Allow(context.Background(), "u") {
		t.Fatal("fallback limiter was not consulted")
	}
}

func TestFirestoreLimiterSkipsStoreDuringCooldown(t *testing.T) {
	store := &fakeStore{err: errors.New("down")}
	clock := time.Unix(1000, 0)
	l := testLimiterAt(store, 100, &clock)
	ctx := context.Background()
	if !l.Allow(ctx, "u") || store.calls != 1 {
		t.Fatalf("first call: calls = %d, want 1", store.calls)
	}
	clock = clock.Add(limitCooldown - time.Second)
	if !l.Allow(ctx, "u") || store.calls != 1 {
		t.Fatalf("within cooldown: calls = %d, want 1", store.calls)
	}
	clock = clock.Add(2 * time.Second)
	l.Allow(ctx, "u")
	if store.calls != 2 {
		t.Fatalf("after cooldown: calls = %d, want 2", store.calls)
	}
}

func TestFirestoreLimiterCallerCancelDoesNotStartCooldown(t *testing.T) {
	store := &fakeStore{err: context.Canceled}
	l := testLimiter(store, 100)
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	if !l.Allow(cancelled, "u") {
		t.Fatal("fallback answer was not returned")
	}
	if store.calls != 1 {
		t.Fatalf("calls = %d, want 1", store.calls)
	}
	l.Allow(context.Background(), "u")
	if store.calls != 2 {
		t.Fatalf("store skipped after caller cancel: calls = %d, want 2", store.calls)
	}
}

func TestFirestoreLimiterZeroCapacityAlwaysAllows(t *testing.T) {
	l := testLimiter(&fakeStore{err: errors.New("down")}, 0)
	for i := 0; i < 5; i++ {
		if !l.Allow(context.Background(), "u") {
			t.Fatal("denied with capacity 0")
		}
	}
}

func TestNewFirestorePlanLimiterWithoutCredentials(t *testing.T) {
	l, ok, err := NewFirestorePlanLimiter(context.Background(), config.Config{}, slog.Default())
	if l != nil || ok || err != nil {
		t.Fatalf("got (%v, %v, %v), want (nil, false, nil)", l, ok, err)
	}
}
