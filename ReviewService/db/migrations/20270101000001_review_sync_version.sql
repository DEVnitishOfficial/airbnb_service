-- Counts a review's edits and deletion, so the rating batch can mark a review
-- synced only if it has not changed since the batch read it. An edit made
-- while a rating is being sent then keeps the review pending for the next run.
-- +goose Up
-- +goose StatementBegin
ALTER TABLE reviews ADD COLUMN sync_version INT UNSIGNED NOT NULL DEFAULT 0;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE reviews DROP COLUMN sync_version;
-- +goose StatementEnd
