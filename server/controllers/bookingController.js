const Booking = require("../models/Booking");
const User = require("../models/User");
const Notification = require("../models/Notification");

const stripe = process.env.STRIPE_SECRET_KEY ? require("stripe")(process.env.STRIPE_SECRET_KEY) : null;

const reconcileStripeBooking = async (booking) => {
  if (!stripe || !booking || booking.status === "completed" || !booking.stripeSessionId) {
    return booking;
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(booking.stripeSessionId);
    if (session.payment_status === "paid") {
      booking.status = "completed";
      await booking.save();

      const ownerNotif = new Notification({
        user: booking.requester,
        message: `Your payment of $${booking.totalPrice} for ${booking.pet?.name || "the stay"} was successful!`,
        type: "payment_success",
        data: {
          bookingId: booking._id,
          totalPrice: booking.totalPrice,
        },
      });

      let hostNotif = await Notification.findOne({
        user: booking.host,
        "data.bookingId": booking._id,
        type: "booking_accepted",
      });

      if (hostNotif) {
        hostNotif.type = "payment_received";
        hostNotif.message = `Booking approved and paid for ${booking.pet?.name || "the stay"}.`;
        hostNotif.read = false;
        await hostNotif.save();
      } else {
        hostNotif = new Notification({
          user: booking.host,
          message: `You received $${booking.totalPrice} for the stay of ${booking.pet?.name || "a pet"}.`,
          type: "payment_received",
          data: {
            bookingId: booking._id,
            totalPrice: booking.totalPrice,
          },
        });
        await hostNotif.save();
      }

      await ownerNotif.save();

      if (global.io) {
        global.io.to(`user-${booking.requester}`).emit("new-notification", ownerNotif);
        global.io.to(`user-${booking.host}`).emit("new-notification", hostNotif);
        global.io.to(`user-${booking.requester}`).emit("booking-updated", booking);
        global.io.to(`user-${booking.host}`).emit("booking-updated", booking);
      }
    }
  } catch (err) {
    console.error("Stripe reconcile failed for booking", booking._id, err.message);
  }
  return booking;
};

// Get all approved hosts for find-host page (with filtering)
exports.getAllHosts = async (req, res) => {
  try {
    const { petType, maxPrice, experience } = req.query;

    // build filter
    const filter = {
      roles: { $in: ["host"] },
      isActive: true,
      "hostApplication.status": "approved",
    };

    if (petType) {
      filter["hostApplication.preferredPets"] = { $in: [petType] };
    }

    if (maxPrice) {
      filter["hostApplication.pricePerNight"] = { $lte: Number(maxPrice) };
    }

    if (experience) {
      filter["hostApplication.experience"] = { $regex: experience, $options: "i" };
    }

    // exclude the requester so they don't see themselves
    if (req.user && req.user.id) {
      filter._id = { $ne: req.user.id };
    }

    console.log("Filter applied:", JSON.stringify(filter));
    const hosts = await User.find(filter)
      .select("-password")
      .lean();

    console.log(`Found ${hosts.length} hosts matching filter`);
    res.json(hosts);
  } catch (error) {
    console.error("getAllHosts error:", error);
    res.status(500).json({ message: error.message });
  }
};

// Create a booking request
exports.createBooking = async (req, res) => {
  try {
    const { hostId, petId, startDate, endDate, specialRequests } = req.body;
    const requesterId = req.user.id;

    // Validate host exists and is active
    const host = await User.findById(hostId);
    if (!host) return res.status(404).json({ message: "Host not found" });
    if (!host.isActive) {
      return res.status(400).json({ message: "Host account is deactivated" });
    }
    if (host.hostApplication?.status !== "approved") {
      return res.status(400).json({ message: "Host is not approved" });
    }

    // Calculate total price
    const start = new Date(startDate);
    const end = new Date(endDate);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (start < today || end < today) {
      return res
        .status(400)
        .json({ message: "Booking dates cannot be in the past" });
    }

    // Ensure end date is not before start date
    if (end < start) {
      return res
        .status(400)
        .json({ message: "End date must be on or after start date" });
    }

    // Prevent duplicate bookings for the same pet by the same requester on overlapping dates
    const existingBooking = await Booking.findOne({
      requester: requesterId,
      pet: petId,
      status: { $in: ["pending", "accepted"] },
      startDate: { $lte: end },
      endDate: { $gte: start },
    });

    if (existingBooking) {
      return res.status(400).json({
        message: "You already have a booking for this pet during these dates",
      });
    }

    const diffMs = end - start;
    const dayMs = 1000 * 60 * 60 * 24;
    // If start === end, this should count as 1 night (not 0)
    const rawNights = Math.ceil(diffMs / dayMs);
    const nights = Math.max(1, rawNights);

    const totalPrice = nights * host.hostApplication.pricePerNight;

    // Create booking
    const booking = await Booking.create({
      requester: requesterId,
      host: hostId,
      pet: petId,
      startDate,
      endDate,
      totalPrice,
      specialRequests,
      status: "pending",
    });

    // Friendly summary for host
    const startLabel = start.toLocaleDateString();
    const endLabel = end.toLocaleDateString();

    // Notify host
    const notification = await Notification.create({
      user: hostId,
      message: `New booking request from ${req.user.name} (${startLabel} - ${endLabel}, total $${totalPrice})`,
      type: "booking_request",
      data: {
        bookingId: booking._id,
        requesterId: req.user.id,
        requesterName: req.user.name,
        petId,
        startDate,
        endDate,
        totalPrice,
      },
    }).catch(console.error);

    // Emit via WebSocket to host
    if (global.io) {
      global.io.to(`user-${hostId}`).emit("new-notification", {
        _id: notification?._id || "temp-" + Date.now(),
        message: `New booking request from ${req.user.name} (${startLabel} - ${endLabel}, total $${totalPrice})`,
        type: "booking_request",
        data: {
          bookingId: booking._id,
          requesterId: req.user.id,
          requesterName: req.user.name,
          petId,
          startDate,
          endDate,
          totalPrice,
        },
        createdAt: new Date(),
        read: false,
      });
    }

    res.json({ message: "Booking request created", booking });

    if (global.io) {
      global.io.to(`user-${hostId}`).emit("booking-updated", booking);
      global.io.to(`user-${requesterId}`).emit("booking-updated", booking);
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Host accepts a booking
exports.acceptBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const hostId = req.user.id;

    const booking = await Booking.findById(bookingId);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.host.toString() !== hostId) {
      return res.status(403).json({ message: "Not authorized" });
    }

    booking.status = "accepted";
    booking.acceptedAt = new Date();
    await booking.save();

    const startLabel = booking.startDate.toLocaleDateString();
    const endLabel = booking.endDate.toLocaleDateString();

    // Update host notification for this booking request
    const hostNotif = await Notification.findOne({
      user: booking.host,
      type: "booking_request",
      "data.bookingId": booking._id,
    });
    if (hostNotif) {
      hostNotif.type = "booking_accepted";
      hostNotif.message = `Booking accepted — awaiting payment for ${booking.pet?.name || "the stay"}`;
      hostNotif.read = true;
      await hostNotif.save();
    }

    // Notify requester
    const requesterNotif = await Notification.create({
      user: booking.requester,
      message: `Your booking from ${startLabel} to ${endLabel} has been accepted!`,
      type: "booking_accepted",
      data: {
        bookingId: booking._id,
        startDate: booking.startDate,
        endDate: booking.endDate,
        totalPrice: booking.totalPrice,
      },
    }).catch(console.error);

    // Emit to requester
    if (global.io) {
      global.io.to(`user-${booking.requester}`).emit("new-notification", {
        _id: requesterNotif?._id || "temp-" + Date.now(),
        message: `Your booking from ${startLabel} to ${endLabel} has been accepted!`,
        type: "booking_accepted",
        data: {
          bookingId: booking._id,
          startDate: booking.startDate,
          endDate: booking.endDate,
          totalPrice: booking.totalPrice,
        },
        createdAt: new Date(),
        read: false,
      });
    }

    res.json({ message: "Booking accepted", booking });

    if (global.io) {
      global.io.to(`user-${booking.host}`).emit("booking-updated", booking);
      global.io.to(`user-${booking.requester}`).emit("booking-updated", booking);
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Host rejects a booking
exports.rejectBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const hostId = req.user.id;

    const booking = await Booking.findById(bookingId);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.host.toString() !== hostId) {
      return res.status(403).json({ message: "Not authorized" });
    }

    booking.status = "rejected";
    booking.rejectedAt = new Date();
    await booking.save();

    const startLabel = booking.startDate.toLocaleDateString();
    const endLabel = booking.endDate.toLocaleDateString();

    // Update host notification for this booking request
    const hostNotif = await Notification.findOne({
      user: booking.host,
      type: "booking_request",
      "data.bookingId": booking._id,
    });
    if (hostNotif) {
      hostNotif.type = "booking_rejected";
      hostNotif.message = `Booking rejected for ${booking.pet?.name || "the stay"}`;
      hostNotif.read = true;
      await hostNotif.save();
    }

    // Notify requester
    const requesterNotif = await Notification.create({
      user: booking.requester,
      message: `Your booking from ${startLabel} to ${endLabel} was declined`,
      type: "booking_rejected",
      data: {
        bookingId: booking._id,
        startDate: booking.startDate,
        endDate: booking.endDate,
        totalPrice: booking.totalPrice,
      },
    }).catch(console.error);

    if (global.io) {
      global.io.to(`user-${booking.requester}`).emit("new-notification", {
        _id: requesterNotif?._id || "temp-" + Date.now(),
        message: `Your booking from ${startLabel} to ${endLabel} was declined`,
        type: "booking_rejected",
        data: {
          bookingId: booking._id,
          startDate: booking.startDate,
          endDate: booking.endDate,
          totalPrice: booking.totalPrice,
        },
        createdAt: new Date(),
        read: false,
      });
    }

    res.json({ message: "Booking rejected", booking });

    if (global.io) {
      global.io.to(`user-${booking.host}`).emit("booking-updated", booking);
      global.io.to(`user-${booking.requester}`).emit("booking-updated", booking);
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get user's bookings (as requester)
exports.getMyBookings = async (req, res) => {
  try {
    let bookings = await Booking.find({ requester: req.user.id })
      .populate("host", "name email hostApplication profilePic")
      .populate("pet", "name breed")
      .sort({ createdAt: -1 });

    if (stripe) {
      bookings = await Promise.all(bookings.map((booking) => reconcileStripeBooking(booking)));
      bookings = await Booking.find({ requester: req.user.id })
        .populate("host", "name email hostApplication profilePic")
        .populate("pet", "name breed")
        .sort({ createdAt: -1 });
    }

    res.json(bookings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get bookings for a host
exports.cancelBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const requesterId = req.user.id;

    const booking = await Booking.findById(bookingId);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.requester.toString() !== requesterId)
      return res.status(403).json({ message: "Not authorized" });

    if (booking.status !== "pending") {
      return res.status(400).json({ message: "Only pending bookings can be cancelled" });
    }

    booking.status = "cancelled";
    await booking.save();

    const startLabel = booking.startDate.toLocaleDateString();
    const endLabel = booking.endDate.toLocaleDateString();

    // Notify host that the request was cancelled
    const hostNotif = await Notification.create({
      user: booking.host,
      message: `Booking request from ${req.user.name} for ${startLabel} - ${endLabel} was cancelled`,
      type: "booking_cancelled",
      data: {
        bookingId: booking._id,
        requesterId: requesterId,
        startDate: booking.startDate,
        endDate: booking.endDate,
      },
    }).catch(console.error);

    if (global.io) {
      global.io.to(`user-${booking.host}`).emit("new-notification", {
        _id: hostNotif?._id || "temp-" + Date.now(),
        message: `Booking request from ${req.user.name} for ${startLabel} - ${endLabel} was cancelled`,
        type: "booking_cancelled",
        data: {
          bookingId: booking._id,
          requesterId: requesterId,
          startDate: booking.startDate,
          endDate: booking.endDate,
        },
        createdAt: new Date(),
        read: false,
      });
      global.io.to(`user-${requesterId}`).emit("booking-updated", booking);
      global.io.to(`user-${booking.host}`).emit("booking-updated", booking);
    }

    res.json({ message: "Booking cancelled", booking });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getHostBookings = async (req, res) => {
  try {
    let bookings = await Booking.find({ host: req.user.id })
      .populate("requester", "name email profilePic")
      .populate("pet", "name breed")
      .sort({ createdAt: -1 });

    if (stripe) {
      bookings = await Promise.all(bookings.map((booking) => reconcileStripeBooking(booking)));
      bookings = await Booking.find({ host: req.user.id })
        .populate("requester", "name email profilePic")
        .populate("pet", "name breed")
        .sort({ createdAt: -1 });
    }

    res.json(bookings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
