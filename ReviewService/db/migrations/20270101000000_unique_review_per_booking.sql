-- One review per booking: the database refuses a second one even if two
-- requests pass the service's checks at the same time.
-- +goose Up
-- +goose StatementBegin
ALTER TABLE reviews DROP INDEX idx_booking_id, ADD UNIQUE INDEX uq_reviews_booking_id (booking_id);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE reviews DROP INDEX uq_reviews_booking_id, ADD INDEX idx_booking_id (booking_id);
-- +goose StatementEnd
