

# **Airbnb Microservices – Core Features Summary**

This document summarizes the core features and architecture of our Airbnb-style microservices platform.

---

## **1. API Gateway (Golang)**

**Purpose:** The API Gateway acts as the **central entry point** for all requests to the microservices. It ensures **security, routing, and request management**.

### **Key Features:**

* **Central Authentication & Authorization:**

  * Every request to a microservice passes through the gateway.
  * Users must be authenticated via **JWT tokens**.
  * **Role-Based Access Control (RBAC)** ensures only users with appropriate roles (`user` or `admin`) can access certain routes.
  * This protects internal microservices from unauthorized access.

* **Reverse Proxy:**

  * The gateway forwards requests to the correct microservice, hiding the internal endpoints from clients.
  * For example, requests to the BookingService, HotelService, or ReviewService all pass through the gateway first.

* **Rate Limiting:**

  * Requests are limited to **5 per minute per IP** to prevent abuse and ensure fair usage.

* **Internal Microservice Communication:**

  * Two way to communicate with different microservice 

    -  I. Synchronous Communication (Request/Response) 
        * Here we have two options

            i. RESTful APIs -->> use http/https protocol(**used in airbnb**)

            ii. gRPC (Remote Procedure Call) --->> use HTTP/2 with Protocol Buffers (Protobuf) serialization.
    
    - II. Asynchronous Communication (Message-Based)
        * Here also we have two options 

            i. Message Queue method ---->> use AMQP, or Advanced Message Queuing Protocol(RabbitMQ, AWS SQS)**used io-redis and bullmq**

            ii. Publish/Subscribe (Event-Driven) method ----> example Apache Kafka, Redis Pub/Sub

  * The gateway can also handle internal API calls between microservices.
  * It authenticates these calls and aggregates data when needed (e.g., combining user info from AuthService with ReviewService).

**In short:** The gateway acts as a **security checkpoint, traffic manager, and data aggregator** for all microservices.

---

## **2. Booking Service(Typescript)**

**Purpose:** Manages hotel bookings and ensures consistency across the system.

### **Core Logic:**

* Receives booking requests and validates **room availability** via the HotelService(*sync rest api call to hotel microservice*).

* Uses **Redis + RedLock** for distributed locking to prevent multiple users from booking the same room simultaneously.--->> (*await redlock.acquire([bookingResource], ttl);*) ---->bookingREsource has roomId on which lock is put for 60sec after that lock is released.

* Bookings remain in a **pending state** until confirmed.

* After booking creation bookingId is set into the rooms due to which no other user can book that room, but it valid only for 10 mins if the user who created the booking not confirm then when time expires a cronJob runs every minutes who check is there any booking whose status is pending and expiredAt property is less than the current time, then update the booking status as expired and call the hotelService(route /release) to remove the bookingId from the room(make rooms available for other).

* Implementd corner case like the user who has created booking is the same user who is confirming the bookings.


### **Booking Confirmation:**

* Uses **database transactions** to maintain data consistency:

  1. Checks if the operation was already processed using an **IdempotencyKey**.
  2. Updates the booking status to `CONFIRM`.
  3. Marks the IdempotencyKey as finalized to prevent double bookings.

**Key Tables:**

* `Booking` – stores booking info (user, hotel, dates, guests, status).
* `IdempotencyKey` – ensures operations like booking or payment are **idempotent**.

---

## **3. Hotel Service(Typescript)**

**Purpose:** Handles hotel and room management.

### **Key Features:**

1. **Hotel CRUD Operations:** Create, read, update, and delete hotel records.
2. **Room Management:**

   * Check room availability for a given date range.
   * Update booking IDs in rooms when a room is booked.
   * Release rooms for expired or unconfirmed bookings (avoiding “ghost bookings”).
3. **Room Generation & Scheduling:**

   * Bulk creation of rooms using **Redis queues and workers**.
   * Scheduled tasks (cron jobs) extend room availability to maintain a fixed booking window (e.g., 90 days).

4. **Elasticsearch Integration**

* Elasticsearch is a **powerful distributed search and analytics engine** built on top of Apache Lucene.

* Hotel Indexing:

      * On hotel creation, a Redis job queues the hotel ID → worker fetches details → transforms → indexes in Elasticsearch.

      * Supports create, update, delete syncing with MySQL.

* Hotel Search:

      * /search route builds a dynamic ES query using filters (id, name, address, location).

      * Calls ES client (esClient.search) → returns relevant results after filtering the meta data.

---

## **4. Notification Service(Typescript)**

**Purpose:** Sends email notifications to users.

### **Key Features:**

* **Email Queueing:**

  * When an email needs to be sent, it is added to a **Redis queue** with details like recipient, template, and parameters.
* **Workers:** Background workers process the queue and send emails using **nodemailer** with **Handlebars templates** for formatting.

---

## **5. Review Service (Async Rating Calculation)**

**Purpose:** Manages user reviews and calculates hotel ratings.

### **Workflow:**

* A **cron job** periodically aggregates new reviews to calculate hotel ratings.
* Combines review data with **user info from AuthService** to present full review details.
* Updates the HotelService with the **new average rating**.

**Note:** Internal API calls are authenticated through the API Gateway using JWT tokens.

---

## **6. Cross-Cutting Concepts**

* **Idempotency:** Ensures operations like bookings and payments are **not duplicated**.
* **Transactions:** Database operations are executed together to maintain consistency.
* **Redis + RedLock:** Used for **distributed locking** to avoid conflicts in concurrent operations.
* **Cron Jobs:** Scheduled tasks for room availability, cleanup of expired bookings, and asynchronous rating calculations.
* **DTOs & Repositories:** Clean separation of logic layers for **maintainable code**.

---

## **7. Tech Stack & Design Choices**

* **API Gateway:** Golang (fast, concurrent, strongly typed).
* **Microservices:** Node.js + TypeScript for business logic.
* **Database:** Sequelize, Prisma + SQL.
* **Async Jobs:** Redis + BullMQ for email sending and background processing.
* **Security:** JWT + RBAC for authentication and authorization.

---

## **8. Ports and service addresses**

Each service has a fixed default port, so they can all run on one machine. Every address a service calls is set by an environment variable (see each service's `.env.example`). The defaults point at `localhost` for local development; in Docker or production, set them to the services' real addresses. A malformed address stops the service at startup. Because calls between services carry tokens, `http://` is accepted only for `localhost`; other hosts need `https://`, or `ALLOW_PLAINTEXT_SERVICE_URLS=true` where the network between services is private and trusted.

| Service | Default port | Calls | Set with |
|---|---|---|---|
| API Gateway (auth) | 3000 | Hotel, Booking, Review, Notification (welcome mails) | `HOTEL_SERVICE_URL`, `BOOKING_SERVICE_URL`, `REVIEW_SERVICE_URL`, `NOTIFICATION_SERVICE_URL` |
| Hotel Service | 3001 | (none) | |
| Notification Service | 3003 | (none) | |
| Booking Service | 3005 | Hotel | `HOTEL_SERVICE_URL` |
| Review Service | 8081 | Hotel, Gateway (user details) | `HOTEL_SERVICE_URL`, `AUTH_SERVICE_URL` |

A browser frontend on another origin (for example `http://localhost:5173`) can call the gateway only if that origin is listed in the gateway's `CORS_ALLOWED_ORIGINS`, comma separated. Each entry must be a plain origin (`scheme://host[:port]`); `*` is refused, and `http://` is accepted only for `localhost`. A malformed entry stops the gateway at startup. Unset, the gateway sends no CORS headers.

## **9. Run the whole backend with Docker**

```sh
cp .env.example .env    # then fill in the passwords and secrets (see the comments)
docker compose up --build
```

This starts MySQL, Redis, Elasticsearch, every service, and a one-shot migration job per database. Elasticsearch runs in the `elasticsearch` Compose profile, which `.env.example` turns on (`COMPOSE_PROFILES=elasticsearch`). To search MySQL instead, set `SEARCH_ENGINE=mysql` and leave `COMPOSE_PROFILES` empty: Elasticsearch then does not start and nothing waits for it. In Elasticsearch mode, HotelService rebuilds the search index from MySQL at every start and swaps the `hotels` alias to it, so hotels deleted while MySQL served search, and fields added since, are right after a switch back. `npm run reindex` in HotelService does the same rebuild without a restart. Each service waits for its database migrations to finish before it starts. Only the gateway is published, at `http://localhost:3000` and to this machine only (set `GATEWAY_BIND` to change that); everything else is reachable only inside the Compose network.

* **Images:** multi-stage builds. The TypeScript services run compiled JavaScript (`node dist/server.js`) with production dependencies only; the Go services are static binaries on a distroless base. Every container runs as a non-root user.
* **Databases:** one MySQL database and user per service, created on first start (`docker/mysql`). Services connect over TLS (`DB_TLS=skip-verify`), which MySQL 8.4's default sign-in requires.
* **Memory:** about 2.5 GB for Docker. On a smaller machine, set `ES_HEAP=256m` in `.env`.
* **First admin:** sign up through the gateway, then run `docker compose exec gateway /gateway promote-admin you@example.com`. Running it again changes nothing. No account is an admin by default.
* **Reset everything:** `docker compose down -v` deletes the containers and the data volumes.

## **10. API docs, logs and background work**

* **API docs:** the gateway serves its OpenAPI 3 document at `GET /openapi.yaml` (source: `ApiGateway/AuthInGo/apidocs/openapi.yaml`). Open it in Swagger UI or Redoc, or generate a typed client from it. A gateway test fails if a route is missing from the document, or if the document lists a route the gateway does not serve.
* **Logs:** every service writes one JSON object per line to stdout. `LOG_LEVEL` sets the level (`debug`, `info` by default, `warn`, `error`). The Node services also write rotated files under `logs/` when `LOG_TO_FILE=true`.
* **Correlation id:** the gateway keeps a well-formed `X-Correlation-ID` from the caller, or makes one. It returns the id in the response and forwards it to the service it calls. The services pass it on to each other (Booking → Hotel, Review → Hotel and Gateway) and put it on every log line about the request. Search the logs for one id to follow a request through every service. Browsers can read the header, so the frontend can show it next to an error. In the Go services, a request that fails with a 5xx also has its cause on its access line, under `err`, so one error-level line holds the id, the route and the reason.
* **Emails:** NotificationService sends every mail through one queue, with retries.
  * **Welcome:** queued by the gateway after a signup, through NotificationService's internal `POST /api/v1/emails`.
  * **Booking received, confirmed and expired:** queued by BookingService.
  * **Review reminder:** sent once per confirmed stay after checkout, by BookingService's cron.
* **Background work runs inside each API process.** No separate worker process is needed for one instance per service, which is how Compose runs them:
  * **HotelService:** the room-generation worker, the search-indexing worker (in Elasticsearch mode) and the room scheduler (`ROOM_CRON`, daily at 02:00 UTC by default).
  * **BookingService:** the cleanup cron, every minute. It expires unconfirmed bookings, frees their rooms and sends review reminders. A Redis lock lets one instance run each tick.
  * **NotificationService:** the email worker.
  * **ReviewService:** the rating batch, under a MySQL lock.

  Queued jobs retry with exponential backoff. To scale a service out, run extra API instances: the locks keep the crons from doubling up, and the queue workers share the jobs.

---

✅ **Summary:**
This architecture ensures that **all microservices are secured, scalable, and maintainable**. The **API Gateway** centralizes authentication, routing, and request management, while each microservice focuses on its domain logic.

---

