-- One account per email. The column's collation is case-insensitive, so
-- "A@x.com" and "a@x.com" count as the same email.
-- If this fails with a duplicate-entry error, existing accounts share an email:
-- merge or remove them by hand first (accounts cannot be merged automatically).
-- +goose Up
-- +goose StatementBegin
ALTER TABLE users ADD UNIQUE INDEX uq_users_email (email);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE users DROP INDEX uq_users_email;
-- +goose StatementEnd
