const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const dotenv = require("dotenv");
const cors = require("cors");
const path = require("path");
const mongoose = require("mongoose"); // Added
const connectDB = require("./config/db");
const Notification = require("./models/Notification"); // <--- ADD THIS LINE

// Load environment variables from server/.env regardless of the current working directory
dotenv.config({ path: path.join(__dirname, ".env") });

const requiredEnvs = ["MONGO_URI", "JWT_SECRET"];
requiredEnvs.forEach((key) => {
  if (!process.env[key]) {
    console.warn(`⚠️  Missing environment variable: ${key}`);
  }
});

let stripe;
if (process.env.STRIPE_SECRET_KEY) {
  stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
} else {
  console.warn("⚠️  STRIPE_SECRET_KEY is not set. Payment routes will be disabled.");
}
const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

// Import your Booking model (Make sure the path is correct)
const Booking = require("./models/Booking"); 

const processCompletedPayment = async (booking) => {
  if (!booking) return null;
  if (booking.status === "completed") {
    console.log(`✅ Booking ${booking._id} is already completed.`);
    return booking;
  }

  booking.status = "completed";
  await booking.save();

  const senderNote = new Notification({
    user: booking.requester,
    message: `Your payment of $${booking.totalPrice} for ${booking.pet?.name || "the stay"} was successful!`,
    type: "payment_success",
    data: {
      bookingId: booking._id,
      totalPrice: booking.totalPrice,
    },
  });

  let receiverNote = await Notification.findOne({
    user: booking.host,
    "data.bookingId": booking._id,
    type: "booking_accepted",
  });

  if (receiverNote) {
    receiverNote.type = "payment_received";
    receiverNote.message = `Booking approved and paid for ${booking.pet?.name || "the stay"}.`;
    receiverNote.read = false;
  } else {
    receiverNote = new Notification({
      user: booking.host,
      message: `You received $${booking.totalPrice} for the stay of ${booking.pet?.name || "a pet"}.`,
      type: "payment_received",
      data: {
        bookingId: booking._id,
        totalPrice: booking.totalPrice,
      },
    });
  }

  await Promise.all([senderNote.save(), receiverNote.save()]);

  if (global.io) {
    global.io.to(`user-${booking.requester}`).emit("new-notification", senderNote);
    global.io.to(`user-${booking.host}`).emit("new-notification", receiverNote);
    global.io.to(`user-${booking.requester}`).emit("booking-updated", booking);
    global.io.to(`user-${booking.host}`).emit("booking-updated", booking);
  }

  return booking;
};

// Connect to MongoDB
connectDB();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  },
});

global.io = io;

// CORS configuration
app.use(cors({
  origin: "http://localhost:3000",
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
}));



// --- THE STRIPE WEBHOOK ROUTE ---
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if (!stripe || !stripeWebhookSecret) {
    return res.status(503).json({ error: "Stripe is not configured. Webhook cannot be processed." });
  }

  const sig = req.headers["stripe-signature"];
  if (!sig) {
    return res.status(400).json({ error: "Missing Stripe signature header." });
  }

  let event;

  try {
    // Verify the event came from Stripe
    event = stripe.webhooks.constructEvent(req.body, sig, stripeWebhookSecret);
  } catch (err) {
    console.error("Webhook Error:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // --- PASTE YOUR CODE STARTING HERE ---
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    console.log("💰 STRIPE SIGNAL RECEIVED for Booking:", session.metadata.bookingId); // ADD THIS
    // 1. Update the Booking (Populate pet to get the name for the message)
    const booking = await Booking.findById(session.metadata.bookingId).populate('pet');
    if (!booking) {
    console.log("❌ ERROR: Booking ID from Stripe not found in MongoDB"); // ADD THIS
    return res.status(404).json({ error: "Not found" });
  }
    if (booking) {
      await processCompletedPayment(booking);
      console.log(`✅ Payment processed and notifications sent for Booking: ${booking._id}`);
    }
  }
  // --- END OF YOUR CODE ---

  res.json({ received: true });
});

// --- 2. REGULAR MIDDLEWARE ---
app.use(express.json()); // Now we can parse JSON for other routes
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// --- 3. ROUTES ---
app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/pets", require("./routes/petRoutes"));
app.use("/api/notifications", require("./routes/notificationRoutes"));
app.use("/api/bookings", require("./routes/bookingRoutes"));
app.use("/api/messages", require("./routes/messageRoutes"));

// --- 4. THE PAYMENT SESSION ROUTE ---
app.post("/api/payments/create-session", async (req, res) => {
  if (!stripe) {
    return res.status(503).json({ error: "Stripe is not configured. Cannot create payment session." });
  }

  const { bookingId } = req.body;
  try {
    const booking = await Booking.findById(bookingId).populate('pet');
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [{
        price_data: {
          currency: "usd",
          product_data: { name: `PetStay: ${booking.pet?.name || "Pet Stay"}` },
          unit_amount: Math.round(booking.totalPrice * 100), // Cents
        },
        quantity: 1,
      }],
      mode: "payment",
      success_url: "http://localhost:3000/payments?payment=success&session_id={CHECKOUT_SESSION_ID}",
      cancel_url: "http://localhost:3000/payments?payment=cancel",
      metadata: { bookingId: booking._id.toString() }
    });

    booking.stripeSessionId = session.id;
    await booking.save();

    res.json({ url: session.url });
  } catch (err) { 
    console.error("Stripe Session Error:", err.message);
    res.status(500).json({ error: err.message }); 
  }
});

app.post("/api/payments/confirm-session", async (req, res) => {
  if (!stripe) {
    return res.status(503).json({ error: "Stripe is not configured. Cannot confirm session." });
  }

  const { sessionId } = req.body;
  if (!sessionId) {
    return res.status(400).json({ error: "Missing Stripe session ID." });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid") {
      return res.status(400).json({ error: "Payment has not been completed yet." });
    }

    const bookingId = session.metadata?.bookingId;
    if (!bookingId) {
      return res.status(400).json({ error: "Stripe session does not include a booking ID." });
    }

    const booking = await Booking.findById(bookingId).populate("pet");
    if (!booking) {
      return res.status(404).json({ error: "Booking not found." });
    }

    await processCompletedPayment(booking);

    res.json({ message: "Payment confirmed.", booking });
  } catch (err) {
    console.error("Confirm session error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/payments/status", (req, res) => {
  res.json({
    stripeConfigured: Boolean(stripe),
    webhookConfigured: Boolean(stripeWebhookSecret),
  });
});

app.get("/", (req, res) => res.send("API is running..."));

// Socket.IO connection handler
io.on("connection", (socket) => {
  console.log("User connected:", socket.id);
  socket.on("join-user", (userId) => socket.join(`user-${userId}`));
  socket.on("disconnect", () => console.log("User disconnected"));
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));