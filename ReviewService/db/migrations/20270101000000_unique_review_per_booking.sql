-- One review per booking: the database refuses a second one even if two
-- requests pass the service's checks at the same time.
--
-- The old schema allowed several reviews per booking, and the index covers
-- soft-deleted rows too, so duplicates are reconciled first. Per booking it
-- keeps the earliest live review (or, if all are deleted, the earliest one) and
-- moves the others to reviews_duplicate_archive, so no history is lost.
-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS reviews_duplicate_archive LIKE reviews;
-- +goose StatementEnd

-- +goose StatementBegin
INSERT INTO reviews_duplicate_archive
SELECT r.* FROM reviews r
JOIN (
  SELECT booking_id, COALESCE(MIN(CASE WHEN deleted_at IS NULL THEN id END), MIN(id)) AS keep_id
  FROM reviews GROUP BY booking_id HAVING COUNT(*) > 1
) k ON k.booking_id = r.booking_id AND r.id <> k.keep_id;
-- +goose StatementEnd

-- +goose StatementBegin
DELETE r FROM reviews r
JOIN reviews_duplicate_archive a ON a.id = r.id;
-- +goose StatementEnd

-- +goose StatementBegin
ALTER TABLE reviews DROP INDEX idx_booking_id, ADD UNIQUE INDEX uq_reviews_booking_id (booking_id);
-- +goose StatementEnd

-- +goose Down
-- The archive table is kept: dropping it would lose the archived reviews.
-- +goose StatementBegin
ALTER TABLE reviews DROP INDEX uq_reviews_booking_id, ADD INDEX idx_booking_id (booking_id);
-- +goose StatementEnd
