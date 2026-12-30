#!/bin/sh
# Runs once, when the MySQL data volume is first created. Gives each service its
# own database and a user that can reach only that database.
set -eu

mysql --protocol=socket -uroot -p"$MYSQL_ROOT_PASSWORD" <<SQL
CREATE DATABASE IF NOT EXISTS airbnb_auth;
CREATE DATABASE IF NOT EXISTS airbnb_hotel;
CREATE DATABASE IF NOT EXISTS airbnb_booking;
CREATE DATABASE IF NOT EXISTS airbnb_review;

CREATE USER IF NOT EXISTS 'auth'@'%' IDENTIFIED BY '${AUTH_DB_PASSWORD}';
CREATE USER IF NOT EXISTS 'hotel'@'%' IDENTIFIED BY '${HOTEL_DB_PASSWORD}';
CREATE USER IF NOT EXISTS 'booking'@'%' IDENTIFIED BY '${BOOKING_DB_PASSWORD}';
CREATE USER IF NOT EXISTS 'review'@'%' IDENTIFIED BY '${REVIEW_DB_PASSWORD}';

GRANT ALL PRIVILEGES ON airbnb_auth.* TO 'auth'@'%';
GRANT ALL PRIVILEGES ON airbnb_hotel.* TO 'hotel'@'%';
GRANT ALL PRIVILEGES ON airbnb_booking.* TO 'booking'@'%';
GRANT ALL PRIVILEGES ON airbnb_review.* TO 'review'@'%';
SQL
