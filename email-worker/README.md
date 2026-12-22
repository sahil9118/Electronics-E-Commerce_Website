# ElectroMart order email worker

This service runs outside Firebase Functions. It watches Firestore orders and sends three transactional messages through Brevo: Order Placed, Order Confirmed, and Delivered. It does not send a confirmation until the order status actually changes to `Order Confirmed`. Demo orders are excluded by default.

## Required setup

1. Register and verify the sender address and domain in Brevo.
2. Copy `.env.example` to `.env`. Set `BREVO_API_KEY` to a Brevo **API key**, not an SMTP password. Set the verified `BREVO_SENDER_EMAIL` and a fixed `EMAIL_START_AT` go-live timestamp. Keep `.env` private.
3. Give the server Firebase Admin credentials through workload identity, `GOOGLE_APPLICATION_CREDENTIALS`, or a private `FIREBASE_SERVICE_ACCOUNT_JSON` environment variable. Never place service credentials in the image, public website, or repository.
4. Run `npm ci`, then `npm test`, then `npm start` on an always-on Node.js host. For local testing with `.env`, use `npm run start:local`. A Dockerfile is included for container hosts. Put the health endpoint behind the host's HTTPS proxy; the service exposes no public send-email endpoint.
5. Watch `emailJobs` for `sent`, `retry`, or `failed`. A failed job needs investigation before manually resetting its state to `retry`.

The worker uses deterministic Firestore jobs and Brevo's time-limited idempotency header to reduce duplicate sends. A provider acceptance is recorded with its message ID; actual inbox delivery should be monitored in Brevo. It does not scan or send old order history before `EMAIL_START_AT`.

**Checkout dependency:** The current storefront still calls Firebase Functions for secure order placement, payment verification, cancellation, and delivery. On a Firebase Spark project those functions cannot be deployed. To run the entire shop without Blaze, those callable operations must be moved to a separate trusted HTTPS backend too. The email worker alone does not replace checkout.
