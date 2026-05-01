# PetStay

## Project Overview

PetStay is a full-stack marketplace platform connecting pet owners with approved hosts. It is built as a modern JavaScript web application using:

- Frontend: Next.js, React, Axios, Socket.IO client, dynamic route pages, and shared context providers.
- Backend: Node.js, Express, MongoDB/Mongoose, JWT authentication, Socket.IO server, and Stripe Checkout.
- Core domains: user management, pet profiles, booking workflows, host approval, notifications, real-time messaging, and payment reconciliation.

## Folder Structure

- `client/` — Next.js frontend code
  - `pages/` — route pages for the app
  - `components/` — reusable UI components
  - `context/` — React contexts for auth, socket, and pets
  - `services/` — API calls used by the frontend
  - `styles/` — CSS and global styles

- `server/` — backend server
  - `controllers/` — route handlers for business logic
  - `models/` — Mongoose schemas for MongoDB
  - `routes/` — API route definitions
  - `middleware/` — auth and request helpers
  - `config/` — database connection settings

## Setup and Installation

### Prerequisites

- Node.js 18+ / npm
- MongoDB instance
- Stripe account for payments

### Backend Setup

1. Open a terminal in `server/`
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create `server/.env` with:
   ```env
   MONGO_URI=<your-mongo-uri>
   JWT_SECRET=<strong-jwt-secret>
   STRIPE_SECRET_KEY=<stripe-secret-key>
   STRIPE_WEBHOOK_SECRET=<stripe-webhook-secret>
   PORT=5000
   ```
4. Start the backend:
   ```bash
   npm run dev
   ```

### Frontend Setup

1. Open a terminal in `client/`
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the frontend:
   ```bash
   npm run dev
   ```
4. Open the app at `http://localhost:3000`

## Environment Variables

### Backend (`server/.env`)

- `MONGO_URI` — MongoDB connection string
- `JWT_SECRET` — used to sign authentication tokens
- `STRIPE_SECRET_KEY` — Stripe test or live private key
- `STRIPE_WEBHOOK_SECRET` — Stripe webhook signing secret
- `PORT` — server port (default `5000`)

### Frontend

- No frontend environment variables are required in the current setup. The client currently uses hard-coded `http://localhost:5000` backend URLs; for production this should be replaced with `NEXT_PUBLIC_API_URL` or a proxy configuration.

## Backend Architecture

### `server/server.js`

- Loads environment variables from `server/.env`
- Connects to MongoDB using `connectDB()` from `server/config/db.js`
- Sets up Express middleware: `cors`, `express.json()`, and static uploads
- Registers API routes:
  - `/api/auth`
  - `/api/pets`
  - `/api/bookings`
  - `/api/messages`
  - `/api/notifications`
  - `/api/payments`
- Contains the Stripe payment session route, checkout confirmation endpoint, and webhook reconciliation logic
- Creates an HTTP server and attaches Socket.IO for real-time updates

### Database Models

#### `server/models/User.js`

- Stores user account details
- Includes roles such as `owner`, `host`, or `admin`
- Stores auth fields, profile data, and host application info

#### `server/models/Pet.js`

- Stores pet profile details for owners
- Includes name, type, age, description, and image filename

#### `server/models/Booking.js`

- Stores booking requests between owners and hosts
- Fields include `requester`, `host`, `pet`, dates, price, and status

#### `server/models/Notification.js`

- Stores user notifications
- Fields include `user`, `message`, `read`, `type`, and extra `data`

#### `server/models/Message.js`

- Stores two-way chat messages
- Fields include sender, receiver, text, timestamp, and read state

### Middleware

#### `server/middleware/authMiddleware.js`

- Validates JWT tokens sent in `Authorization` header
- Sets `req.user` for authenticated requests
- Rejects unauthorized requests with HTTP 401

## API Routes

### Auth routes (`server/routes/authRoutes.js`)

- `POST /api/auth/register` — create a new user account
- `POST /api/auth/login` — authenticate and return a JWT

### Pet routes (`server/routes/petRoutes.js`)

- `GET /api/pets` — fetch all pets
- `GET /api/pets/:id` — fetch one pet by ID
- `POST /api/pets` — create a new pet profile
- `PUT /api/pets/:id` — update a pet profile
- `DELETE /api/pets/:id` — remove a pet profile

### Booking routes (`server/routes/bookingRoutes.js`)

- `GET /api/bookings/my-bookings` — owner’s bookings
- `GET /api/bookings/host-bookings` — host’s received bookings
- `POST /api/bookings` — create a booking request
- `PUT /api/bookings/:bookingId/accept` — host accepts a booking request
- `PUT /api/bookings/:bookingId/reject` — host rejects a booking request

### Message routes (`server/routes/messageRoutes.js`)

- `GET /api/messages/:userId` — message history with a user
- `POST /api/messages` — send a new chat message
- `GET /api/messages/unread-count` — unread message badge count

### Notification routes (`server/routes/notificationRoutes.js`)

- `GET /api/notifications` — fetch notifications for the logged in user
- `PUT /api/notifications/mark-read/:id` — mark notification as read

### Payment routes

- `POST /api/payments/create-session` — create Stripe checkout session
- `GET /api/payments/status` — check Stripe configuration status
- `POST /api/payments/confirm-session` — confirm Stripe checkout session result

## Frontend Architecture

### `client/pages/_app.js`

- Wraps all pages with `AuthContext` and `SocketContext`
- Keeps authentication and socket state available globally

### Context providers

- `client/context/AuthContext.js` — login state, current user, JWT token, auth helpers
- `client/context/SocketContext.js` — Socket.IO connection and event listeners
- `client/context/PetContext.js` — pet state management for the owner pages

### Core UI pages

#### `client/pages/index.js`

- Home page and entry route for the application

#### `client/pages/login.js` and `client/pages/register.js`

- Authentication pages for signing in and creating accounts

#### `client/pages/pets.js`

- Owner pet management page
- Uses `PetContext` to create, update, and delete pets

#### `client/pages/payments.js`

- Shows accepted bookings that require payment
- Uses backend payment endpoints to launch Stripe checkout

#### `client/pages/notifications.js`

- Displays current user notifications
- Lets users open the notification dropdown and mark notifications read

#### `client/pages/messages/[userId].js` and `client/pages/message.js`

- Chat interfaces for messaging between users
- Real-time message delivery using Socket.IO

#### `client/pages/find-host.js`

- Search and filter hosts for a pet stay
- Uses host filters and booking creation

#### `client/pages/becomehost.js`

- Host application page for owners who want to become hosts

#### `client/pages/bookings.js`

- Shows sent and received bookings separately
- Uses real-time refresh when booking updates arrive

#### `client/pages/history.js`

- Shows booking history for the current user

#### `client/pages/admin/*`

- Admin pages to manage users and hosts

### Reusable components

- `client/components/navbar.js` — top navigation bar for all pages
- `client/components/NotificationItem.js` — single notification list item
- `client/components/petcard.js` — pet display card in the pet list
- `client/components/HostCard.js` — host profile card with booking modal
- `client/components/HostFilter.js` — host search filter UI
- `client/components/HostApplicationForm.js` — form fields for host applications
- `client/components/welcomebanner.js` — branded welcome header

## Payment Flow

1. The frontend page `payments.js` calls `POST /api/payments/create-session`.
2. The server creates a Stripe checkout session using the booking total.
3. Stripe redirects the user to checkout and returns to `http://localhost:3000/payments` after success.
4. `payments.js` confirms the payment and refreshes booking state.
5. The server can also receive webhook events for payment completion if configured.

## Notification Flow

- The backend creates notifications for payment success and other triggers
- `client/components/navbar.js` fetches notifications and shows unread count
- Socket.IO pushes live updates to the current user

## Real-Time Updates

- Socket.IO is configured in `server/server.js`
- Users join rooms by ID through the socket context
- Events like `new-notification` and `booking-updated` update the client UI instantly

## Notes and Best Practices

- Keep `server/.env` secure and out of source control
- Use Stripe test keys for development
- If port conflicts occur, stop the running process or change `client`/`server` ports
- The front end is currently hard-coded to use `http://localhost:5000` for API calls

## File Reference

### Backend

- `server/server.js` — application entry point, middleware, routes, Stripe setup
- `server/config/db.js` — MongoDB connection helper
- `server/middleware/authMiddleware.js` — JWT auth guard
- `server/controllers/*` — individual controller logic for each model
- `server/routes/*` — API route definitions
- `server/models/*` — MongoDB schemas

### Frontend

- `client/pages/*` — Next.js pages and route handlers
- `client/components/*` — reusable UI components
- `client/context/*` — global state providers
- `client/services/authService.js` — auth HTTP service helper

## Run Checklist

1. Start MongoDB or use a cloud MongoDB URI
2. Run the backend in `server/`
3. Run the frontend in `client/`
4. Use `http://localhost:3000` to access the app

## If You Need to Extend the App

- Add new API routes in `server/routes`
- Add controller logic in `server/controllers`
- Add a Mongoose schema in `server/models`
- Add a new page in `client/pages`
- Add shared UI in `client/components`

---

This README documents the full project setup, architecture, feature flow, routes, and the files needed to extend or debug the application.
