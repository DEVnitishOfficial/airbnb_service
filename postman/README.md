# Postman collection

Every API across the five services (78 requests in 12 folders): all 52
gateway routes, plus the internal service-to-service routes.

## Use it

1. In Postman choose **Import**, then select both files in this folder:
   - `airbnb_service.postman_collection.json`
   - `local.postman_environment.json`
2. Select the **Airbnb service · local** environment (top right).
3. Start the stack: `docker compose up -d --wait`. The gateway is at http://localhost:3000.
4. Run folder **2. Auth**. Then make the admin account an admin (once):
   `docker compose exec gateway /gateway promote-admin admin@example.com`
5. Wait a minute (sign-in is limited to 10 requests a minute), then run the
   folders in order, or use **Run collection** for all of them.

Requests save what later ones need into the environment: the tokens, `userId`,
`hotelId`, `roomCategoryId`, `bookingId`, `idempotencyKey`, `reviewId`,
`roleId` and `permissionId`. Each request checks its status code, so the
runner shows what passed.

## The flow it walks through

| Folder | What it shows |
|---|---|
| 1. System | `/ping`, `/health`, `/ready`, `/openapi.yaml` |
| 2. Auth | sign up, sign in (the token is saved), profile; wrong password (401), invalid fields (400) |
| 3. Users | a user by id, all users (admin only; 403 for a guest), usernames for ids |
| 4. Hotels | create (admin), list, search, detail, update, not found (404) |
| 5. Rooms | room type, generate nights (queued), free nights for the stay |
| 6. Bookings | hold rooms (PENDING, 10 minutes), confirm, confirm again (200, same booking), your bookings, one booking, invalid dates (400) |
| 7. Reviews | create (409 until the stay is over; that's expected), list by user, hotel and booking, edit |
| 8–10. Roles, permissions, user roles | the admin role system end to end |
| 11. Internal | calls straight to each service with `X-Internal-Token`; 401 without it |
| 12. Cleanup | cancels the booking (its rooms are released), then deletes what the run created |

## Notes

- **Card payments:** run the collection with Stripe off (the default). With
  Stripe on, a booking is confirmed by paying for it, so "Confirm" answers 409
  by design; pay through the web app instead (see `Frontend/README.md`).
- **Dates:** `checkIn` / `checkOut` default to 14–16 days from today. Set them
  in the environment to try other dates.
- **Tracing:** every request sends a fresh `X-Correlation-ID` and logs it in
  the Postman console. Search the services' logs for it
  (`docker compose logs | grep <id>`) to follow one request through every service.
- **Folder 11** needs each service's port reachable. Run the service locally,
  or run the collection inside the compose network. Paste
  `INTERNAL_SERVICE_TOKEN` from your `.env` into the `internalToken` variable.
- **From the command line**, inside the compose network (this also reaches folder 11):

  ```sh
  docker run --rm --network <project>_backend -v "$PWD/postman:/etc/newman" \
    postman/newman:6-alpine run airbnb_service.postman_collection.json \
    -e local.postman_environment.json \
    --env-var baseUrl=http://gateway:3000 --env-var internalToken=<token> \
    --env-var hotelServiceUrl=http://hotel-service:3001 \
    --env-var bookingServiceUrl=http://booking-service:3005 \
    --env-var notificationServiceUrl=http://notification-service:3003 \
    --env-var reviewServiceUrl=http://review-service:8081
  ```

- The full reference is the OpenAPI spec at http://localhost:3000/openapi.yaml
  (Postman can import that URL too).
