# ElectroMart order email worker

This service runs outside Firebase Functions. It watches saved Firestore order status history and sends transactional messages through Brevo for Order Placed, Stock Review, Order Confirmed, Processing, Shipped, Out for Delivery, Delivered, Cancelled, Return Requested, Returned, Refund Initiated, and Refunded. It sends only when a status actually changes; repeated saves of the same status do not create another message. Demo orders are excluded by default.

## Required setup

1. Register and verify the sender address and domain in Brevo.
2. Copy `.env.example` to `.env`. Set either `BREVO_SMTP_LOGIN` and `BREVO_SMTP_KEY` from Brevo's SMTP tab, or `BREVO_API_KEY` for the HTTP API. SMTP keys and API keys are different. Set the verified `BREVO_SENDER_EMAIL` and a fixed `EMAIL_START_AT` go-live timestamp. Keep `.env` private.
3. Give the server Firebase Admin credentials through workload identity, `GOOGLE_APPLICATION_CREDENTIALS`, or a private `FIREBASE_SERVICE_ACCOUNT_JSON` environment variable. Never place service credentials in the image, public website, or repository.
4. Run `npm ci`, then `npm test`, then `npm start` on an always-on Node.js host. For local testing with `.env`, use `npm run start:local`. A Dockerfile is included for container hosts. Put the health endpoint behind the host's HTTPS proxy; the service exposes no public send-email endpoint.
5. Watch `emailJobs` for `sent`, `retry`, or `failed`. A failed job needs investigation before manually resetting its state to `retry`.

The worker uses a deterministic Firestore job for each status transition. HTTP API sends also use Brevo's time-limited idempotency header. SMTP sends use a stable Message-ID for tracing but Brevo does not provide the same idempotency guarantee over SMTP. A provider acceptance is recorded with its message ID; actual inbox delivery should be monitored in Brevo. It does not send order history before `EMAIL_START_AT`. A crash after Brevo accepts an email but before the job is marked sent can still lead to a duplicate.

**Vercel deployment:** A static GitHub-to-Vercel deployment does not start this long-running worker. Vercel Daemons can host it as a container in production, subject to the account's continuous-compute quota. Configure the daemon and private Production environment variables before enabling an instance; confirm the instance is running in Vercel logs. Vercel Functions and Cron Jobs are alternatives when continuous compute is unsuitable, but require changing the worker's event trigger.

**Checkout dependency:** The current storefront still calls Firebase Functions for secure order placement, payment verification, cancellation, and delivery. On a Firebase Spark project those functions cannot be deployed. To run the entire shop without Blaze, those callable operations must be moved to a separate trusted HTTPS backend too. The email worker alone does not replace checkout.
